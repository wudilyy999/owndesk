"""Linux process supervision for pinned plugin lifecycle/background entrypoints."""

import asyncio
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import uuid


def write_json(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_suffix(".partial")
    temporary.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temporary.replace(file)


def identity(pid):
    try:
        text = Path(f"/proc/{pid}/stat").read_text()
        fields = text[text.rfind(")") + 2 :].split()
        return None if fields[0] == "Z" else fields[19]
    except FileNotFoundError:
        return None


def status(root, service_id):
    file = root / ".pa-services" / (service_id + ".json")
    state = (
        json.loads(file.read_text())
        if file.exists()
        else {"id": service_id, "phase": "stopped"}
    )
    state["alive"] = bool(
        state.get("pid")
        and identity(1) == state.get("containerStartTicks")
        and identity(state["pid"]) == state.get("startTicks")
    )
    return state


def control(request, root):
    import re

    operation = request["operation"]
    service_id = operation["input"].get("serviceId", "default")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", service_id):
        raise ValueError("Invalid service identity")
    state = status(root, service_id)
    if operation["method"] == "status":
        return state
    if operation["method"] == "stop":
        if state["alive"]:
            # Capture children while the parent still exists, including detached groups.
            family = {state["pid"]: state["startTicks"]}
            changed = True
            while changed:
                changed = False
                for file in Path("/proc").glob("[0-9]*/stat"):
                    try:
                        text = file.read_text()
                        fields = text[text.rfind(")") + 2 :].split()
                        pid = int(file.parent.name)
                        if int(fields[1]) in family and pid not in family:
                            family[pid] = fields[19]
                            changed = True
                    except FileNotFoundError:
                        continue
            os.killpg(state["pid"], signal.SIGTERM)
            deadline = time.time() + 5
            while (
                identity(state["pid"]) == state["startTicks"] and time.time() < deadline
            ):
                time.sleep(0.1)
            for pid, ticks in family.items():
                if identity(pid) == ticks:
                    try:
                        os.kill(pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
        if operation["input"].get("apiWorker"):
            startup = root / ".pa-services" / "api.startup.json"
            if startup.exists():
                startup.unlink()
        state.update(alive=False, phase="stopped")
        write_json(root / ".pa-services" / (service_id + ".json"), state)
        return state
    if operation["method"] != "start":
        raise ValueError("Unknown service control")
    if state["alive"]:
        return state
    run_id = "service-" + uuid.uuid4().hex
    file = root / ".pa-services" / (service_id + ".request.json")
    child_request = {**request, "service_id": service_id, "service_run_id": run_id}
    write_json(file, child_request)
    log = root / ".pa-services" / (service_id + ".log")
    with log.open("ab") as output, file.open("rb") as input:
        process = subprocess.Popen(
            [
                sys.executable,
                str(root / ".pa-bridge.py"),
                "--prepared",
                "--service-worker",
            ],
            stdin=input,
            stdout=output,
            stderr=output,
            cwd=root,
            start_new_session=True,
            env={**os.environ, "PA_ACTION_ID": run_id},
        )
    state = {
        "id": service_id,
        "runId": run_id,
        "pid": process.pid,
        "startTicks": identity(process.pid),
        "containerStartTicks": identity(1),
        "phase": "starting",
        "alive": True,
    }
    write_json(root / ".pa-services" / (service_id + ".json"), state)
    return state


async def invoke_api(request, root):
    operation = {
        **request["operation"],
        "kind": "service",
        "method": "start",
        "input": {"serviceId": "api", "apiWorker": True},
    }
    state = control({**request, "operation": operation}, root)
    action = os.environ["PA_ACTION_ID"]
    folder = root / ".pa-services" / "api.requests"
    file = folder / (action + ".request.json")
    response = folder / (action + ".response.json")
    write_json(file, {"action": action, "request": request})
    while not response.exists():
        if not status(root, "api")["alive"]:
            raise RuntimeError("Plugin API process stopped before returning its result")
        await asyncio.sleep(0.1)
    result = json.loads(response.read_text())
    file.unlink()
    response.unlink()
    if result.get("error"):
        raise RuntimeError(result["error"])
    value = result["value"]
    value["additional"]["apiWorker"] = status(root, "api")
    return value


async def serve_api(stopped, root, bridge, agent):
    folder = root / ".pa-services" / "api.requests"
    while not stopped.is_set():
        for file in sorted(folder.glob("*.request.json")):
            response = file.with_name(file.name.replace("request", "response"))
            if response.exists():
                continue
            command = json.loads(file.read_text())
            identity_before = os.environ["PA_ACTION_ID"]
            context_before = bridge.AgentContext.current_context
            try:
                os.environ["PA_ACTION_ID"] = command["action"]
                request = {**command["request"], "service_api_local": True}
                bridge.install_runtime(request, root)
                caller = bridge.Agent(request, root)
                caller.host.secret_values.update(agent.host.secret_values)
                value = await bridge.run_operation(request, root)
                agent.host.secret_values.update(caller.host.secret_values)
                api = value["additional"]["api"]
                body = api.get("body")
                startup_file = root / ".pa-services" / "api.startup.json"
                if (
                    isinstance(body, dict)
                    and body.get("ok") is True
                    and isinstance(body.get("running"), bool)
                ):
                    action = request["operation"]["input"].get("action")
                    known = (
                        json.loads(startup_file.read_text())
                        if startup_file.exists()
                        else {}
                    )
                    if action == "start" and body["running"]:
                        known[request["operation"]["entry"]] = request["operation"]
                    elif action == "stop" and not body["running"]:
                        known.pop(request["operation"]["entry"], None)
                    if action in {"start", "stop"}:
                        write_json(startup_file, known)
                write_json(
                    response, {"value": bridge.redact_plugin_result(value, caller)}
                )
            except Exception as error:
                write_json(
                    response,
                    {
                        "error": bridge.redact_plugin_result(
                            str(error), bridge.AgentContext.current_context.agent0
                        )
                    },
                )
            finally:
                os.environ["PA_ACTION_ID"] = identity_before
                bridge.AgentContext.current_context = context_before
        await asyncio.sleep(0.1)


async def drive(request, root, bridge):
    operation = request["operation"]
    stopped = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stopped.set)
    state_file = root / ".pa-services" / (request["service_id"] + ".json")
    # Parent writes the process identity before initialization can update its phase.
    while True:
        if state_file.exists():
            state = json.loads(state_file.read_text())
            if state.get("runId") == request["service_run_id"]:
                break
        await asyncio.sleep(0.01)
    with bridge.contextlib.redirect_stdout(
        bridge.RedactedStream(sys.stderr)
    ), bridge.contextlib.redirect_stderr(bridge.RedactedStream(sys.stderr)):
        bridge.install_runtime(request, root)
        agent = bridge.Agent(request, root)
        try:
            if operation["input"].get("apiWorker"):
                startup_file = root / ".pa-services" / "api.startup.json"
                for startup in (
                    json.loads(startup_file.read_text())
                    if startup_file.exists()
                    else {}
                ).values():
                    value = await bridge.run_operation(
                        {**request, "service_api_local": True, "operation": startup},
                        root,
                    )
                    body = value["additional"]["api"].get("body")
                    if (
                        not isinstance(body, dict)
                        or body.get("ok") is not True
                        or body.get("running") is not True
                    ):
                        raise RuntimeError(
                            "Original plugin API failed to restore its background service"
                        )
                    state["startupResult"] = value
                process = None
            elif operation["entry"] == "hooks.py":
                request = {
                    **request,
                    "operation": {
                        **operation,
                        "kind": "hook",
                        "method": operation["input"].get("hook", "install"),
                        "input": operation["input"].get("arguments", {}),
                    },
                }
                await bridge.run_operation(request, root)
                process = None
            elif operation["entry"].startswith("api/"):
                api_operation = {
                    **operation,
                    "kind": "api",
                    "input": operation["input"].get("apiInput", {}),
                }
                state["startupResult"] = await bridge.run_operation(
                    {**request, "operation": api_operation}, root
                )
                api = state["startupResult"]["additional"]["api"]
                if not 200 <= api["status"] < 300 or (
                    isinstance(api.get("body"), dict) and api["body"].get("ok") is False
                ):
                    raise RuntimeError("Original service API reported startup failure")
                process = None
            else:
                file = (root / operation["entry"]).resolve()
                if not file.is_relative_to(root):
                    raise ValueError("Background entrypoint escaped its package")
                command = (
                    [sys.executable, str(file)]
                    if file.suffix == ".py"
                    else ["bash", str(file)]
                )
                process = await asyncio.create_subprocess_exec(
                    *command, *operation["input"].get("argv", []), cwd=root
                )
            state.update(phase="ready", alive=True)
            write_json(state_file, bridge.redact_plugin_result(state, agent))
            bridge.commit_data_version(root)
            if process:
                exit_task = asyncio.create_task(process.wait())
                stop_task = asyncio.create_task(stopped.wait())
                finished, _ = await asyncio.wait(
                    [exit_task, stop_task], return_when=asyncio.FIRST_COMPLETED
                )
                if exit_task in finished:
                    raise RuntimeError(
                        "Plugin background process exited with status "
                        + str(exit_task.result())
                    )
                process.terminate()
                await process.wait()
                stop_task.cancel()
            else:
                if operation["input"].get("apiWorker"):
                    await serve_api(stopped, root, bridge, agent)
                else:
                    await stopped.wait()
                if (
                    operation["entry"].startswith("api/")
                    and "stopInput" in operation["input"]
                ):
                    await bridge.run_operation(
                        {
                            **request,
                            "operation": {
                                **operation,
                                "kind": "api",
                                "input": operation["input"]["stopInput"],
                            },
                        },
                        root,
                    )
                module = getattr(agent, "_last_hook", None)
                callback = getattr(module, "uninstall", None)
                if callback:
                    result = callback()
                    if bridge.inspect.isawaitable(result):
                        await result
            state.update(phase="stopped", alive=False)
            write_json(state_file, state)
        except BaseException as error:
            state.update(
                phase="failed",
                alive=False,
                error=bridge.redact_plugin_result(str(error), agent),
            )
            write_json(state_file, state)
            raise
