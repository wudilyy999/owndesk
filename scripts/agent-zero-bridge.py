"""Agent Zero's Python tool contract on OwnDesk's durable workstation.

Helper contract: agent0ai/agent-zero a6e41ca5 (MIT); see agent-zero-compat/.
The host owns task/model/desktop lifecycles and all action receipts.
"""
import asyncio
from collections import OrderedDict
import contextlib
from dataclasses import dataclass
from enum import Enum
import hashlib
import importlib
import importlib.util
import inspect
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import types
import uuid


@dataclass
class Response:
    message: str
    break_loop: bool
    additional: dict | None = None


def coerce_bool(value, default):
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        if value.strip().lower() in {"1", "true", "yes", "on"}:
            return True
        if value.strip().lower() in {"0", "false", "no", "off"}:
            return False
    if isinstance(value, (int, float)):
        return bool(value)
    return default


def write_json(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(file.name + ".partial")
    temporary.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temporary.replace(file)


class LogEntry:
    def __init__(self, **kwargs):
        self.id = kwargs.pop("id", None) or str(uuid.uuid4())
        self.content = ""
        self.heading = ""
        self.kvps = {}
        self.update(**kwargs)

    def update(self, **kwargs):
        self.__dict__.update(kwargs)
        print(json.dumps({"plugin_log": kwargs}, ensure_ascii=False, default=str), file=sys.stderr)

    def stream(self, heading=None, content=None, **kwargs):
        if heading is not None:
            kwargs["heading"] = self.heading + heading
        if content is not None:
            kwargs["content"] = self.content + content
        self.update(**kwargs)

    def output(self):
        return {key: getattr(self, key) for key in ("id", "heading", "content", "kvps")}


class Logger:
    def __init__(self):
        self.logs = []
        self.progress = ""

    def log(self, **kwargs):
        entry = LogEntry(**kwargs)
        self.logs.append(entry)
        return entry

    def set_progress(self, progress, no=0, active=True):
        self.progress = progress
        self.log(type="progress", content=progress, no=no, active=active)

    def output(self, start=None, end=None):
        return [entry.output() for entry in self.logs[slice(start, end)]]


class PrintStyle:
    """Console text goes to the host's existing shell log."""
    def __init__(self, **kwargs):
        self.options = kwargs

    def get(self, *args, sep=" ", **kwargs):
        return sep.join(str(value) for value in args)

    def print(self, *args, sep=" ", end="\n", flush=True):
        print(*args, sep=sep, end=end, flush=flush, file=sys.stderr)

    def stream(self, *args, sep=" ", flush=True):
        self.print(*args, sep=sep, end="", flush=flush)

    @staticmethod
    def standard(*args, **kwargs):
        PrintStyle().print(*args, **kwargs)

    hint = info = success = warning = error = debug = standard


class LoopData:
    def __init__(self, **kwargs):
        self.iteration = -1
        self.system = []
        self.history_output = []
        self.protocol_temporary = OrderedDict()
        self.protocol_persistent = OrderedDict()
        self.extras_temporary = OrderedDict()
        self.extras_persistent = OrderedDict()
        self.params_temporary = {}
        self.params_persistent = {}
        self.current_tool = None
        self.last_response = ""
        self.__dict__.update(kwargs)


class AgentContextType(Enum):
    USER = "user"
    TASK = "task"
    BACKGROUND = "background"


class AgentContext:
    """The current OwnDesk task, with persisted plugin-local context data."""
    current_context = None

    def __init__(self, request, root):
        self.id = request["context_id"]
        self.name = request["agent_name"]
        self.log = Logger()
        self.type = AgentContextType.TASK
        self.paused = False
        self.state_path = root / ".pa-state" / (self.id + ".context.json")
        self.data = json.loads(self.state_path.read_text(encoding="utf-8")) if self.state_path.exists() else {}
        self.output_data = {}
        AgentContext.current_context = self

    @classmethod
    def get(cls, id):
        return cls.current_context if cls.current_context and cls.current_context.id == id else None

    @classmethod
    def use(cls, id):
        value = cls.get(id)
        if value is None:
            raise ValueError("Only the current OwnDesk task context is available to this plugin")
        return value

    @classmethod
    def all(cls):
        return [cls.current_context] if cls.current_context else []

    @classmethod
    def current(cls):
        return cls.current_context

    @staticmethod
    def generate_id():
        return uuid.uuid4().hex[:12]

    def get_data(self, key, recursive=True):
        return self.data.get(key)

    def set_data(self, key, value, recursive=True):
        self.data[key] = value
        write_json(self.state_path, self.data)

    def get_output_data(self, key, recursive=True):
        return self.output_data.get(key)

    def set_output_data(self, key, value, recursive=True):
        self.output_data[key] = value

    def get_agent(self):
        return self.agent0

    def communicate(self, *args, **kwargs):
        raise NotImplementedError("Use OwnDesk's task conversation tools to send messages")

    def run_task(self, *args, **kwargs):
        raise NotImplementedError("Use OwnDesk's delegation tools to start another agent")


class Agent:
    def __init__(self, request, root):
        self.root = root
        self.agent_name = request["agent_name"]
        self.number = 0
        self.config = types.SimpleNamespace(profile="", additional={})
        self.context = AgentContext(request, root)
        self.context.agent0 = self
        self.state_path = root / ".pa-state" / (request["context_id"] + ".json")
        self.data = json.loads(self.state_path.read_text(encoding="utf-8")) if self.state_path.exists() else {}
        self.loop_data = LoopData()
        self.intervention = None

    def get_data(self, key, default=None):
        return self.data.get(key, default)

    def set_data(self, key, value):
        self.data[key] = value
        write_json(self.state_path, self.data)

    def hist_add_tool_result(self, name, text, **kwargs):
        print(json.dumps({"tool": name, "message": text}, ensure_ascii=False), file=sys.stderr)

    def read_prompt(self, file, **kwargs):
        from helpers import files
        return files.read_prompt_file(file, [str(self.root / "prompts")], _agent=self, **kwargs).rstrip("\n")

    def parse_prompt(self, file, **kwargs):
        from helpers import files
        return files.parse_file(file, [str(self.root / "prompts")], _agent=self, **kwargs)

    async def handle_intervention(self, progress=""):
        # Cancellation and human takeover terminate the original shell action.
        await self.wait_if_paused()
        await asyncio.sleep(0)

    async def wait_if_paused(self):
        if self.context.paused:
            raise InterruptedError("Plugin context is paused")

    async def call_utility_model(self, *args, **kwargs):
        raise NotImplementedError("Plugin model requests must use OwnDesk's model ledger; this interface is not connected yet")


class Tool:
    def __init__(self, agent, name, method, args, message, loop_data, **kwargs):
        self.agent, self.name, self.method = agent, name, method
        self.args, self.message, self.loop_data = args, message, loop_data
        self.kwargs = kwargs
        self.progress = ""

    def nice_key(self, key):
        return key.replace("_", " ").capitalize()

    def get_log_object(self):
        heading = self.name + (":" + self.method if self.method else "")
        return self.agent.context.log.log(type="tool", heading=heading, content="", kvps=self.args)

    async def before_execution(self, **kwargs):
        self.log = self.get_log_object()

    async def after_execution(self, response, **kwargs):
        self.agent.hist_add_tool_result(self.name, response.message, **(response.additional or {}))
        self.log.update(content=response.message)

    async def set_progress(self, content):
        self.progress = content or ""
        self.log.update(content=self.progress)

    def add_progress(self, content):
        self.progress += content or ""


def module(name, **values):
    result = types.ModuleType(name)
    result.__dict__.update(values)
    sys.modules[name] = result
    parent, _, child = name.rpartition(".")
    if parent in sys.modules:
        setattr(sys.modules[parent], child, result)
    return result


def install_runtime(request, root):
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", request["plugin"]):
        raise ValueError("Invalid plugin name")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", request["context_id"]):
        raise ValueError("Invalid task context")
    plugin = request["plugin"]
    helper_dir = root / ".pa-runtime" / "helpers"
    module("helpers", __path__=[str(helper_dir)])
    errors = importlib.import_module("helpers.errors")
    strings = importlib.import_module("helpers.strings")
    files = importlib.import_module("helpers.files")
    files._base_dir = str(root)
    module("agent", Agent=Agent, AgentContext=AgentContext, AgentContextType=AgentContextType,
           LoopData=LoopData, InterventionException=errors.InterventionException)
    module("helpers.tool", Tool=Tool, Response=Response, coerce_bool=coerce_bool)
    module("helpers.print_style", PrintStyle=PrintStyle)
    module("helpers.log", Log=Logger, LogItem=LogEntry)
    module("helpers.runtime", is_dockerized=lambda: True, is_development=lambda: False)
    config_path = root / ".pa-state" / (request["context_id"] + ".config.json")

    def get_plugin_config(plugin_name, agent=None, **kwargs):
        if plugin_name != plugin:
            return None
        config = json.loads(json.dumps(request["config"]))
        if config_path.exists():
            config.update(json.loads(config_path.read_text(encoding="utf-8")))
        return config

    def save_plugin_config(plugin_name, project_name="", agent_profile="", settings=None, **kwargs):
        if plugin_name != plugin or project_name or agent_profile:
            raise ValueError("Configuration writes are limited to this plugin in the current OwnDesk task")
        if not isinstance(settings, dict):
            raise ValueError("Plugin configuration must be a JSON object")
        write_json(config_path, settings)

    def find_plugin_dir(plugin_name):
        return str(root) if plugin_name == plugin else None

    def asset_path(plugin_name, project_name, agent_profile, *subpaths):
        if plugin_name != plugin or project_name or agent_profile:
            raise ValueError("Only this plugin's task-local assets are available")
        return str(root.joinpath(*subpaths))

    def find_plugin_asset(plugin_name, *subpaths, **kwargs):
        folder = find_plugin_dir(plugin_name)
        target = Path(folder).joinpath(*subpaths) if folder else None
        return {"path": str(target), "project_name": "", "agent_profile": ""} if target and target.exists() else None

    module("helpers.plugins", get_plugin_config=get_plugin_config, save_plugin_config=save_plugin_config,
           find_plugin_dir=find_plugin_dir, get_plugin_dir=find_plugin_dir,
           get_enabled_plugins=lambda agent=None: [plugin],
           get_toggle_state=lambda name: "enabled" if name == plugin else "disabled",
           determine_plugin_asset_path=asset_path, find_plugin_asset=find_plugin_asset)
    module("helpers.projects", CONTEXT_DATA_KEY_PROJECT="project",
           get_context_project_name=lambda context: context.get_data("project"),
           get_projects_parent_folder=lambda: str(root / "usr" / "projects"),
           get_project_folder=lambda name: str(root / "usr" / "projects" / name),
           get_project_meta=lambda name, *subpaths: str(root.joinpath("usr", "projects", name, ".a0proj", *subpaths)))
    module("usr", __path__=[])
    module("usr.plugins", __path__=[])
    module("usr.plugins." + plugin, __path__=[str(root)])
    module("python", __path__=[])
    sys.modules["python"].helpers = sys.modules["helpers"]
    sys.modules["python.helpers"] = sys.modules["helpers"]
    # Known legacy imports share the same class/module identity.
    for name in ("tool", "strings", "files", "errors", "plugins", "print_style", "projects", "dirty_json", "defer"):
        sys.modules["python.helpers." + name] = importlib.import_module("helpers." + name)
    return strings


def load_tool_class(plugin, tool_name, root):
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,100}", tool_name):
        raise ValueError("Invalid tool name")
    full_name = "usr.plugins." + plugin + ".tools." + tool_name
    spec = importlib.util.spec_from_file_location(full_name, root / "tools" / (tool_name + ".py"))
    loaded = importlib.util.module_from_spec(spec)
    sys.modules[full_name] = loaded
    spec.loader.exec_module(loaded)
    classes = [value for _, value in inspect.getmembers(loaded, inspect.isclass)
               if value is not Tool and issubclass(value, Tool) and not inspect.isabstract(value)]
    local = [value for value in classes if value.__module__ == full_name]
    if local:
        leaf = [value for value in local if not any(value is not other and issubclass(other, value) for other in local)]
        if len(leaf) != 1:
            raise ValueError("Tool module defines multiple concrete entrypoints")
        return leaf[0]
    if classes:
        return classes[-1]  # Agent Zero's fallback for imported tool entrypoints.
    raise ValueError("Tool module has no helpers.tool.Tool entrypoint")


def prepare_python(request, root):
    requirements = request.get("python_requirements", [])
    if not requirements:
        return None
    version = f"{sys.version_info.major}.{sys.version_info.minor}"
    recipe = json.dumps(requirements, separators=(",", ":"))
    key = hashlib.blake2b(recipe.encode(), digest_size=8).hexdigest()
    environment = root / ".pa-python" / (version + "-" + key)
    python = environment / "bin" / "python"
    ready = environment / "ready.json"
    import fcntl
    environment.parent.mkdir(parents=True, exist_ok=True)
    with (environment.parent / (environment.name + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if ready.exists():
            return python
        subprocess.run([sys.executable, "-m", "venv", "--system-site-packages", str(environment)], check=True, timeout=60)
        plan = environment / "requirements.txt"
        plan.write_text("\n".join(requirements) + "\n", encoding="utf-8")
        log_file = environment / "install.log"
        with log_file.open("w", encoding="utf-8") as log:
            installed = subprocess.run([str(python), "-m", "pip", "install", "--no-input", "--disable-pip-version-check", "-r", str(plan)],
                                       stdout=log, stderr=subprocess.STDOUT, timeout=480)
        if installed.returncode:
            raise RuntimeError("Python dependency preparation failed. " + log_file.read_text(encoding="utf-8")[-4000:])
        resolved = subprocess.run([str(python), "-m", "pip", "list", "--local", "--format=json", "--disable-pip-version-check"],
                                  check=True, capture_output=True, text=True, timeout=30)
        write_json(ready, {"python": version, "requirements": requirements, "resolved": json.loads(resolved.stdout)})
        return python


def save_receipt(root, value):
    action_id = os.environ["PA_ACTION_ID"]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", action_id):
        raise ValueError("Invalid action identity")
    result = root / ".pa-results" / (action_id + ".json")
    write_json(result, value)
    print("Plugin result saved: " + str(result))


async def run_tool(request, root):
    with contextlib.redirect_stdout(sys.stderr):
        install_runtime(request, root)
        cls = load_tool_class(request["plugin"], request["tool"], root)
        agent = Agent(request, root)
        tool = cls(agent=agent, name=request["tool"], method=request.get("method"), args=request["args"], message="", loop_data=agent.loop_data)
        agent.loop_data.current_tool = tool
        await tool.before_execution(**request["args"])
        response = await tool.execute(**request["args"])
        if not isinstance(response, Response) or not isinstance(response.message, str):
            raise TypeError("Plugin tool must return helpers.tool.Response with a text message")
        await tool.after_execution(response, **request["args"])
    save_receipt(root, {"message": response.message, "breakLoopRequested": response.break_loop, "additional": response.additional})


def main():
    request = json.load(sys.stdin)
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", request["plugin"]) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,100}", request["tool"]):
        raise ValueError("Invalid plugin or tool name")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", request["context_id"]):
        raise ValueError("Invalid task context")
    root = Path(__file__).resolve().parent
    if request.get("runtime") == 2 and "--prepared" not in sys.argv:
        try:
            python = prepare_python(request, root)
        except (OSError, RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
            save_receipt(root, {"ok": False, "rejectedBeforeEffect": True, "phase": "prepare", "message": str(error),
                                "breakLoopRequested": False, "additional": None})
            return
        if python:
            process = subprocess.run([str(python), str(Path(__file__).resolve()), "--prepared"], input=json.dumps(request), text=True)
            raise SystemExit(process.returncode)
    asyncio.run(run_tool(request, root))


if __name__ == "__main__":
    main()
