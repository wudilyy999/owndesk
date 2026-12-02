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
import threading
import time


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
        print(
            json.dumps({"plugin_log": kwargs}, ensure_ascii=False, default=str),
            file=sys.stderr,
        )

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


class HostServiceError(RuntimeError):
    pass


class HostClient:
    """Durable request files serviced by the current OwnDesk Shell action."""

    def __init__(self, root):
        action = os.environ["PA_ACTION_ID"]
        if not re.fullmatch(r"[A-Za-z0-9_-]+", action):
            raise ValueError("Invalid action identity")
        self.folder = root / ".pa-host" / action
        self.counter = 0
        self.secret_values = {}
        self.lock = threading.Lock()

    def call(self, method, params):
        with self.lock:
            self.counter += 1
            number = self.counter
        request = {"number": number, "method": method, "params": params}
        write_json(self.folder / f"{number}.request.json", request)
        response = self.folder / f"{number}.response.json"
        while not response.exists():
            time.sleep(0.1)
        result = json.loads(response.read_text(encoding="utf-8"))
        if method == "plugin.config.save":
            write_json(self.folder / f"{number}.consumed.json", {"received": True})
            (self.folder / f"{number}.request.json").unlink()
        if method == "secrets.load":
            write_json(self.folder / f"{number}.consumed.json", {"received": True})
            response.unlink()
            if result["ok"]:
                self.secret_values.update(result["value"])
        if not result["ok"]:
            raise HostServiceError(result["error"])
        return result["value"]

    async def acall(self, method, params):
        return await asyncio.to_thread(self.call, method, params)


class HostedModel:
    def __init__(self, agent):
        self.agent = agent

    async def unified_call(
        self,
        system_message="",
        user_message="",
        messages=None,
        response_callback=None,
        reasoning_callback=None,
        **kwargs,
    ):
        result = await self.agent.host.acall(
            "model.call",
            {
                "system": system_message,
                "message": user_message,
                **(
                    {"messages": serialize_messages(messages)}
                    if messages is not None
                    else {}
                ),
            },
        )
        if response_callback:
            value = response_callback(result["text"], result["text"])
            if inspect.isawaitable(value):
                await value
        if reasoning_callback and result.get("reasoning"):
            value = reasoning_callback(result["reasoning"], result["reasoning"])
            if inspect.isawaitable(value):
                await value
        return result["text"], result.get("reasoning", "")

    async def ainvoke(self, messages, **kwargs):
        result = await self.agent.host.acall(
            "model.call", {"messages": serialize_messages(messages)}
        )
        return types.SimpleNamespace(
            content=result["text"],
            usage_metadata=result.get("usage"),
            response_metadata={"finish_reason": result.get("finishReason")},
        )

    def invoke(self, messages, **kwargs):
        result = self.agent.host.call(
            "model.call", {"messages": serialize_messages(messages)}
        )
        return types.SimpleNamespace(
            content=result["text"],
            usage_metadata=result.get("usage"),
            response_metadata={"finish_reason": result.get("finishReason")},
        )


def serialize_messages(messages):
    result = []
    roles = {"human": "user", "ai": "assistant"}
    for message in messages:
        if isinstance(message, dict):
            role, content = message["role"], message["content"]
        else:
            role, content = message.type, message.content
        result.append({"role": roles.get(role, role), "content": content})
    return result


class HistoryMessage(dict):
    def __getattr__(self, name):
        return self[name]

    def output_text(self):
        return (
            self["content"]
            if isinstance(self["content"], str)
            else json.dumps(self["content"], ensure_ascii=False)
        )


class PluginHistory:
    def __init__(self, host, context_id):
        self.host, self.context_id = host, context_id

    def output(self):
        rows = self.host.call("context.history", {"id": self.context_id})
        return [
            HistoryMessage(
                ai=row["role"] == "assistant", content=row["content"], id=row["id"]
            )
            for row in rows
        ]

    def output_text(self, human_label="user", ai_label="assistant"):
        return "\n".join(
            f"{ai_label if row['ai'] else human_label}: {row['content']}"
            for row in self.output()
        )

    def output_langchain(self):
        return [
            {"role": "assistant" if row["ai"] else "user", "content": row["content"]}
            for row in self.output()
        ]

    def all_messages(self):
        return self.output()

    def new_topic(self):
        return self.host.call("context.topic", {"id": self.context_id})


class AgentContextType(Enum):
    USER = "user"
    TASK = "task"
    BACKGROUND = "background"


@dataclass
class UserMessage:
    message: str
    attachments: list | None = None
    system_message: list | None = None
    id: str | None = None


class TrackedList(list):
    def __init__(self, values, changed):
        self.changed = changed
        super().__init__(track(value, changed) for value in values)

    def append(self, value):
        super().append(track(value, self.changed))
        self.changed()

    def extend(self, values):
        super().extend(track(value, self.changed) for value in values)
        self.changed()

    def insert(self, index, value):
        super().insert(index, track(value, self.changed))
        self.changed()

    def __setitem__(self, key, value):
        super().__setitem__(
            key,
            (
                [track(item, self.changed) for item in value]
                if isinstance(key, slice)
                else track(value, self.changed)
            ),
        )
        self.changed()

    def __delitem__(self, key):
        super().__delitem__(key)
        self.changed()

    def pop(self, *args):
        value = super().pop(*args)
        self.changed()
        return value

    def remove(self, value):
        super().remove(value)
        self.changed()

    def clear(self):
        super().clear()
        self.changed()


class TrackedDict(dict):
    def __init__(self, values, changed):
        self.changed = changed
        super().__init__((key, track(value, changed)) for key, value in values.items())

    def __setitem__(self, key, value):
        super().__setitem__(key, track(value, self.changed))
        self.changed()

    def __delitem__(self, key):
        super().__delitem__(key)
        self.changed()

    def setdefault(self, key, value=None):
        if key not in self:
            self[key] = value
        return self[key]

    def update(self, *args, **kwargs):
        for key, value in dict(*args, **kwargs).items():
            self[key] = value

    def pop(self, key, *args):
        value = super().pop(key, *args)
        self.changed()
        return value

    def clear(self):
        super().clear()
        self.changed()


def track(value, changed):
    if isinstance(value, dict):
        return TrackedDict(value, changed)
    if isinstance(value, list):
        return TrackedList(value, changed)
    return value


class SyncedContextData(TrackedDict):
    def __init__(self, values, context):
        self.context = context
        super().__init__(values, self.commit)

    def commit(self):
        self.context.host.call(
            "context.data", {"id": self.context.id, "value": dict(self)}
        )
        if self.context.state_path:
            write_json(self.context.state_path, dict(self))


class ChildAgent:
    def __init__(self, context, parent):
        self.context, self.config, self.host = context, parent.config, parent.host
        self.agent_name = context.name
        self.number = 0
        self.history = PluginHistory(parent.host, context.id)
        self.loop_data = LoopData()

    async def _process_chain(self, message, user=True):
        self.context.communicate(message)
        return await self.context.wait()

    async def monologue(self):
        return await self.context.wait()

    def concat_messages(self, messages=None):
        return self.history.output_text()

    def hist_add_message(self, ai, content, id=None, **kwargs):
        channel = (
            "memory" if isinstance(content, dict) and "memory" in content else "visible"
        )
        value = content.get("memory", "") if channel == "memory" else content
        result = self.host.call(
            "context.message",
            {
                "id": self.context.id,
                "messageId": id or uuid.uuid4().hex,
                "role": "assistant" if ai else "user",
                "content": value,
                "channel": channel,
            },
        )
        return HistoryMessage(ai=ai, content=value, id=result["id"])


class ContextTask:
    def __init__(self, context, accepted):
        self.context, self.accepted = context, accepted

    async def result(self):
        return await self.context.wait()

    def is_ready(self):
        return not self.context.is_running()

    def is_alive(self):
        return self.context.is_running()

    def kill(self, terminate_thread=False):
        return self.context.kill_process()


class AgentContext:
    """The current OwnDesk task, with persisted plugin-local context data."""

    current_context = None

    def __init__(
        self,
        request=None,
        root=None,
        *,
        config=None,
        id=None,
        name=None,
        type=None,
        **kwargs,
    ):
        if request is not None and not isinstance(request, dict):
            config, request = request, None
        if request is None:
            parent = AgentContext.current_context.agent0
            created = parent.host.call(
                "context.create",
                {
                    "name": name or "Subagent",
                    "profile": getattr(config, "profile", ""),
                    **({"id": id} if id else {}),
                },
            )
            self._remote(created, parent)
            if type is not None:
                self.type = type
            return
        self.host = None
        self.config = config
        self.id = request["context_id"]
        self.name = request["agent_name"]
        self.log = Logger()
        self.type = AgentContextType.TASK
        self.paused = False
        self.state_path = root / ".pa-state" / (self.id + ".context.json")
        self.data = (
            json.loads(self.state_path.read_text(encoding="utf-8"))
            if self.state_path.exists()
            else {}
        )
        self.output_data = {}
        AgentContext.current_context = self

    def _remote(self, value, parent):
        self.id, self.name = value["id"], value["name"]
        self.host, self.config = parent.host, parent.config
        self.log, self.type = Logger(), AgentContextType.TASK
        self.paused, self.state_path = False, None
        self.data = SyncedContextData(value.get("data", {}), self)
        self.output_data = {}
        self.agent0 = ChildAgent(self, parent)

    @classmethod
    def get(cls, id):
        if cls.current_context and cls.current_context.id == id:
            return cls.current_context
        parent = cls.current_context.agent0 if cls.current_context else None
        if parent and parent.host:
            try:
                value = parent.host.call("context.get", {"id": id})
            except HostServiceError as error:
                if "does not belong" in str(error):
                    return None
                raise
            result = cls.__new__(cls)
            result._remote(value, parent)
            return result
        return None

    @classmethod
    def use(cls, id):
        value = cls.get(id)
        if value is None:
            raise ValueError(
                "Only the current OwnDesk task context is available to this plugin"
            )
        return value

    @classmethod
    def all(cls):
        current = cls.current_context
        if current and current.host:
            return [
                cls.get(value["id"]) for value in current.host.call("context.list", {})
            ]
        return [current] if current else []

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
        if self.state_path:
            write_json(self.state_path, self.data)

    def get_output_data(self, key, recursive=True):
        return self.output_data.get(key)

    def set_output_data(self, key, value, recursive=True):
        self.output_data[key] = value

    def get_agent(self):
        return self.agent0

    def communicate(self, message, broadcast_level=1):
        text = message.message if isinstance(message, UserMessage) else str(message)
        accepted = self.host.call(
            "context.start",
            {
                "id": self.id,
                "message": text,
                **(
                    {"messageId": message.id}
                    if isinstance(message, UserMessage) and message.id
                    else {}
                ),
            },
        )
        return ContextTask(self, accepted)

    def is_running(self):
        value = self.host.call("context.status", {"id": self.id})
        return value["status"] not in ("idle", "completed", "failed", "cancelled")

    def kill_process(self):
        return self.host.call("context.cancel", {"id": self.id})

    async def wait(self):
        while True:
            value = await self.host.acall("context.status", {"id": self.id})
            if value["status"] in ("completed", "failed", "cancelled"):
                return json.dumps(
                    value.get("result")
                    or {"status": value["status"], "error": value.get("error")},
                    ensure_ascii=False,
                )
            await asyncio.sleep(0.2)

    def reset(self):
        self.data.clear()

    @classmethod
    def remove(cls, id):
        current = cls.current_context
        if not current or not current.host:
            raise ValueError("No active plugin context")
        return current.host.call("context.remove", {"id": id})

    def run_task(self, message, **kwargs):
        return self.communicate(message)


class Agent:
    def __init__(self, request, root):
        self.root = root
        self.host = HostClient(root) if request.get("runtime") == 3 else None
        self.agent_name = request["agent_name"]
        self.number = 0
        self.config = types.SimpleNamespace(profile="", additional={})
        self.context = AgentContext(request, root)
        self.context.agent0 = self
        self.context.config = self.config
        self.context.host = self.host
        if self.host:
            saved = (
                self.host.call("context.data", {"id": self.context.id})
                if request.get("operation", {}).get("kind") != "service"
                else self.context.data
            )
            self.context.data = SyncedContextData(saved, self.context)
        self.state_path = root / ".pa-state" / (request["context_id"] + ".json")
        self.data = (
            json.loads(self.state_path.read_text(encoding="utf-8"))
            if self.state_path.exists()
            else {}
        )
        self.loop_data = LoopData()
        self.history = (
            PluginHistory(self.host, request["context_id"]) if self.host else None
        )
        self.intervention = None
        self.live_data = {}

    def get_data(self, key, default=None):
        return self.live_data.get(key, self.data.get(key, default))

    def set_data(self, key, value):
        try:
            json.dumps(value)
        except TypeError:
            # Original plugins also keep process/browser objects for the current invocation.
            self.live_data[key] = value
            return
        self.live_data.pop(key, None)
        self.data[key] = value
        write_json(self.state_path, self.data)

    def concat_messages(self, messages=None):
        if self.history is None:
            raise HostServiceError(
                "Refresh this plugin installation to enable conversation reads"
            )
        return self.history.output_text()

    def hist_add_message(self, ai, content, id=None, **kwargs):
        channel = (
            "memory" if isinstance(content, dict) and "memory" in content else "visible"
        )
        value = content.get("memory", "") if channel == "memory" else content
        result = self.host.call(
            "context.message",
            {
                "id": self.context.id,
                "messageId": id or uuid.uuid4().hex,
                "role": "assistant" if ai else "user",
                "content": value,
                "channel": channel,
            },
        )
        return HistoryMessage(ai=ai, content=value, id=result["id"])

    def hist_add_tool_result(self, tool_name, text, /, **kwargs):
        print(
            json.dumps({"tool": tool_name, "message": text}, ensure_ascii=False),
            file=sys.stderr,
        )

    def read_prompt(self, file, **kwargs):
        from helpers import files

        return files.read_prompt_file(
            file, [str(self.root / "prompts")], _agent=self, **kwargs
        ).rstrip("\n")

    def parse_prompt(self, file, **kwargs):
        from helpers import files

        return files.parse_file(
            file, [str(self.root / "prompts")], _agent=self, **kwargs
        )

    async def handle_intervention(self, progress=""):
        # Cancellation and human takeover terminate the original shell action.
        await self.wait_if_paused()
        await asyncio.sleep(0)

    async def wait_if_paused(self):
        if self.context.paused:
            raise InterruptedError("Plugin context is paused")

    def get_utility_model(self):
        if self.host is None:
            raise HostServiceError(
                "Refresh this plugin installation to enable host services in new tasks"
            )
        return HostedModel(self)

    get_chat_model = get_utility_model

    async def call_utility_model(
        self, system, message, callback=None, background=False
    ):
        result, _ = await self.get_utility_model().unified_call(
            system_message=system, user_message=message
        )
        if callback:
            value = callback(result)
            if inspect.isawaitable(value):
                await value
        return result

    async def call_chat_model(
        self,
        messages,
        response_callback=None,
        reasoning_callback=None,
        background=False,
        explicit_caching=True,
    ):
        return await self.get_chat_model().unified_call(
            messages=messages,
            response_callback=response_callback,
            reasoning_callback=reasoning_callback,
        )


class ImmediateProgress:
    def __await__(self):
        if False:
            yield
        return None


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
        return self.agent.context.log.log(
            type="tool", heading=heading, content="", kvps=self.args
        )

    async def before_execution(self, **kwargs):
        self.log = self.get_log_object()

    async def after_execution(self, response, **kwargs):
        self.agent.hist_add_tool_result(
            self.name, response.message, **(response.additional or {})
        )
        self.log.update(content=response.message)

    def set_progress(self, content):
        self.progress = content or ""
        self.log.update(content=self.progress)
        return ImmediateProgress()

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
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    helper_dir = root / ".pa-runtime" / "helpers"
    module("helpers", __path__=[str(helper_dir)])
    errors = importlib.import_module("helpers.errors")
    strings = importlib.import_module("helpers.strings")
    files = importlib.import_module("helpers.files")
    files._base_dir = "/a0" if request.get("runtime") == 3 else str(root)
    module(
        "agent",
        Agent=Agent,
        AgentContext=AgentContext,
        AgentContextType=AgentContextType,
        LoopData=LoopData,
        UserMessage=UserMessage,
        AgentConfig=types.SimpleNamespace,
        InterventionException=errors.InterventionException,
    )
    module("helpers.tool", Tool=Tool, Response=Response, coerce_bool=coerce_bool)
    module("helpers.print_style", PrintStyle=PrintStyle)
    module("helpers.log", Log=Logger, LogItem=LogEntry)
    module("helpers.runtime", is_dockerized=lambda: True, is_development=lambda: False)
    if request.get("runtime") == 3:

        def initialize_agent():
            import copy

            return copy.deepcopy(AgentContext.current_context.agent0.config)

        def mark_dirty_all(reason="plugin"):
            return AgentContext.current_context.agent0.host.call(
                "events.emit", {"reason": reason}
            )

        module("initialize", initialize_agent=initialize_agent)
        module("helpers.guids", generate_id=lambda length=12: uuid.uuid4().hex[:length])
        module("helpers.state_monitor_integration", mark_dirty_all=mark_dirty_all)

        def log_user_message(
            context, message, attachments=None, message_id=None, source=""
        ):
            return context.host.call(
                "context.message",
                {
                    "id": context.id,
                    "messageId": message_id or uuid.uuid4().hex,
                    "role": "user",
                    "content": message,
                    "source": source,
                },
            )

        module("helpers.message_queue", log_user_message=log_user_message)

        from helpers import secrets

        module(
            "helpers.settings",
            get_settings=lambda: AgentContext.current_context.agent0.host.call(
                "settings.get", {}
            ),
            get_settings_for_prompt=lambda: AgentContext.current_context.agent0.host.call(
                "settings.get", {}
            ),
            set_settings_delta=lambda values, **kwargs: AgentContext.current_context.agent0.host.call(
                "settings.update", {"values": values}
            ),
            set_settings=lambda values, **kwargs: AgentContext.current_context.agent0.host.call(
                "settings.update", {"values": values}
            ),
        )
    config_path = root / ".pa-state" / (request["context_id"] + ".config.json")

    def get_plugin_config(plugin_name, agent=None, **kwargs):
        if plugin_name.replace("-", "_") != plugin:
            return None
        config = json.loads(json.dumps(request["config"]))
        if request.get("runtime") != 3 and config_path.exists():
            config.update(json.loads(config_path.read_text(encoding="utf-8")))
        if request.get("runtime") == 3 and "§§secret(" in json.dumps(
            config, ensure_ascii=False
        ):
            from helpers.secrets import get_secrets_manager

            config = get_secrets_manager(AgentContext.current()).expand(config)
        return config

    def save_plugin_config(
        plugin_name, project_name="", agent_profile="", settings=None, **kwargs
    ):
        if plugin_name.replace("-", "_") != plugin or project_name or agent_profile:
            raise ValueError(
                "Configuration writes are limited to this plugin in the current OwnDesk task"
            )
        if not isinstance(settings, dict):
            raise ValueError("Plugin configuration must be a JSON object")
        if request.get("runtime") == 3:
            host = AgentContext.current().agent0.host
            saved = host.call("plugin.config.save", {"values": settings})

            def remember(value, safe):
                if (
                    isinstance(safe, str)
                    and safe.startswith("§§secret(")
                    and isinstance(value, str)
                ):
                    host.secret_values[safe[9:-1]] = value
                elif isinstance(value, dict) and isinstance(safe, dict):
                    for key, item in value.items():
                        remember(item, safe[key])
                elif isinstance(value, list) and isinstance(safe, list):
                    for item, result in zip(value, safe):
                        remember(item, result)

            remember(settings, saved)
            request["config"].update(saved)
            write_json(config_path, saved)
        else:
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
        return (
            {"path": str(target), "project_name": "", "agent_profile": ""}
            if target and target.exists()
            else None
        )

    module(
        "helpers.plugins",
        get_plugin_config=get_plugin_config,
        save_plugin_config=save_plugin_config,
        find_plugin_dir=find_plugin_dir,
        get_plugin_dir=find_plugin_dir,
        get_enabled_plugins=lambda agent=None: [plugin],
        get_toggle_state=lambda name: "enabled" if name == plugin else "disabled",
        determine_plugin_asset_path=asset_path,
        find_plugin_asset=find_plugin_asset,
    )
    sys.modules["plugins"] = sys.modules["helpers.plugins"]
    if request.get("runtime") == 3:
        from helpers.plugin_memory import Memory, Document

        sys.modules["plugins"].__path__ = []
        for name in (
            "usr.plugins.memory",
            "usr.plugins.memory.helpers",
            "plugins._memory",
            "plugins._memory.helpers",
            "usr.plugins._memory",
            "usr.plugins._memory.helpers",
        ):
            module(name, __path__=[])
        for name in (
            "helpers.memory",
            "usr.plugins.memory.helpers.memory",
            "plugins._memory.helpers.memory",
            "usr.plugins._memory.helpers.memory",
        ):
            module(name, Memory=Memory, Document=Document)
    module(
        "helpers.projects",
        CONTEXT_DATA_KEY_PROJECT="project",
        get_context_project_name=lambda context: context.get_data("project"),
        get_projects_parent_folder=lambda: str(root / "usr" / "projects"),
        get_project_folder=lambda name: str(root / "usr" / "projects" / name),
        get_project_meta=lambda name, *subpaths: str(
            root.joinpath("usr", "projects", name, ".a0proj", *subpaths)
        ),
    )
    module("usr", __path__=[])
    module("usr.plugins", __path__=[])
    module("usr.plugins." + plugin, __path__=[str(root)])
    module("python", __path__=[])
    sys.modules["python"].helpers = sys.modules["helpers"]
    sys.modules["python.helpers"] = sys.modules["helpers"]
    # Known legacy imports share the same class/module identity.
    for name in (
        "tool",
        "strings",
        "files",
        "errors",
        "plugins",
        "print_style",
        "projects",
        "dirty_json",
        "defer",
    ):
        sys.modules["python.helpers." + name] = importlib.import_module(
            "helpers." + name
        )
    return strings


def load_tool_class(plugin, tool_name, root):
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,100}", tool_name):
        raise ValueError("Invalid tool name")
    full_name = "usr.plugins." + plugin + ".tools." + tool_name
    spec = importlib.util.spec_from_file_location(
        full_name, root / "tools" / (tool_name + ".py")
    )
    loaded = importlib.util.module_from_spec(spec)
    sys.modules[full_name] = loaded
    spec.loader.exec_module(loaded)
    classes = [
        value
        for _, value in inspect.getmembers(loaded, inspect.isclass)
        if value is not Tool
        and issubclass(value, Tool)
        and not inspect.isabstract(value)
    ]
    local = [value for value in classes if value.__module__ == full_name]
    if local:
        leaf = [
            value
            for value in local
            if not any(
                value is not other and issubclass(other, value) for other in local
            )
        ]
        if len(leaf) != 1:
            raise ValueError("Tool module defines multiple concrete entrypoints")
        return leaf[0]
    if classes:
        return classes[-1]  # Agent Zero's fallback for imported tool entrypoints.
    raise ValueError("Tool module has no helpers.tool.Tool entrypoint")


def prepare_python(request, root):
    spec = importlib.util.spec_from_file_location(
        "pa_dependency_preparation", root / ".pa-runtime/helpers/preparation.py"
    )
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded.prepare(request, root)


def commit_data_version(root):
    if not (root / ".pa-adoption.json").exists():
        return
    write_json(root.parent / ".pa-active.json", {"commit": root.name})
    staged = root / ".pa-migration.json"
    if staged.exists():
        value = json.loads(staged.read_text())
        value["status"] = "adopted"
        write_json(staged, value)
    (root / ".pa-adoption.json").unlink()


def save_receipt(root, value):
    action_id = os.environ["PA_ACTION_ID"]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", action_id):
        raise ValueError("Invalid action identity")
    result = root / ".pa-results" / (action_id + ".json")
    write_json(result, value)
    print("Plugin result saved: " + str(result))


class RedactedStream:
    def __init__(self, stream):
        self.stream, self.filter, self.values = stream, None, {}

    def write(self, text):
        context = AgentContext.current_context
        values = context.host.secret_values if context and context.host else {}
        if values != self.values:
            from helpers.secrets import StreamingSecretsFilter

            if self.filter:
                self.stream.write(self.filter.finalize())
            self.values = dict(values)
            self.filter = StreamingSecretsFilter(values)
        self.stream.write(self.filter.process_chunk(text) if self.filter else text)
        return len(text)

    def flush(self):
        if self.filter:
            self.stream.write(self.filter.finalize())
        return self.stream.flush()


def redact_plugin_result(value, agent):
    if isinstance(value, str):
        for secret in (
            sorted(agent.host.secret_values.values(), key=len, reverse=True)
            if agent.host
            else []
        ):
            if secret:
                value = value.replace(secret, "[plugin credential]")
        return value
    if isinstance(value, dict):
        return {key: redact_plugin_result(item, agent) for key, item in value.items()}
    if isinstance(value, list):
        return [redact_plugin_result(item, agent) for item in value]
    return value


async def run_operation(request, root):
    operation = request["operation"]
    if "§§secret(" in json.dumps(operation["input"], ensure_ascii=False):
        from helpers.secrets import get_secrets_manager

        operation = {
            **operation,
            "input": get_secrets_manager(AgentContext.current()).expand(
                operation["input"]
            ),
        }
    if operation["kind"] == "event":
        from helpers.extension import call_extensions_async

        agent = AgentContext.current().agent0
        values = dict(operation["input"])
        agent.loop_data.last_response = values.get("last_response", "")
        if values.get("user_message"):
            message = values.pop("user_message")
            agent.last_user_message = HistoryMessage(
                id=message["id"], content=message["text"], ai=False
            )
            agent.loop_data.user_message = agent.last_user_message
        result_data = values.get("result_data")
        if isinstance(result_data, dict) and isinstance(
            result_data.get("llm_result"), dict
        ):
            llm = result_data["llm_result"]
            result_data["llm_result"] = types.SimpleNamespace(
                **{
                    **llm,
                    "function_calls": [
                        types.SimpleNamespace(**call)
                        for call in llm.get("function_calls", [])
                    ],
                }
            )
        values["loop_data"] = agent.loop_data
        if isinstance(values.get("response"), str):
            values["response"] = Response(values["response"], False)
        await call_extensions_async(operation["entry"], agent=agent, **values)
        pending = asyncio.all_tasks() - {asyncio.current_task()}
        if pending:
            await asyncio.gather(*pending)
        if operation["entry"] == "system_prompt":
            for extra in agent.loop_data.extras_persistent.values():
                if isinstance(extra, dict) and extra.get("type") == "text":
                    values["system_prompt"].append(extra["text"])
        if result_data and isinstance(
            result_data.get("llm_result"), types.SimpleNamespace
        ):
            llm = result_data["llm_result"]
            result_data["llm_result"] = {
                **vars(llm),
                "function_calls": [vars(call) for call in llm.function_calls],
            }
        values.pop("loop_data", None)
        if isinstance(values.get("response"), Response):
            values["response"] = values["response"].message
        return {
            "message": "Original plugin event completed: " + operation["entry"],
            "breakLoopRequested": False,
            "additional": {"event": values},
        }
    if operation["kind"] == "prepare":
        prepared = list((root / ".pa-python").glob("*/ready.json"))
        return {
            "message": "Plugin dependencies prepared",
            "breakLoopRequested": False,
            "additional": {
                "environments": [json.loads(file.read_text()) for file in prepared]
            },
        }
    file = (root / operation["entry"]).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        raise ValueError("Operation escaped its pinned package")
    if operation["kind"] == "service":
        from helpers.services import control

        return {
            "message": "Plugin background " + operation["method"] + " completed",
            "breakLoopRequested": False,
            "additional": {"service": control(request, root)},
        }
    if operation["kind"] == "api" and not request.get("service_api_local"):
        from helpers.services import invoke_api

        return await invoke_api(request, root)
    if operation["kind"] == "api":
        from helpers.api import ApiHandler, Response as ApiResponse
        from flask import Flask, request as flask_request

        spec = importlib.util.spec_from_file_location(
            "usr.plugins." + request["plugin"] + ".api." + file.stem, file
        )
        loaded = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = loaded
        spec.loader.exec_module(loaded)
        classes = [
            value
            for _, value in inspect.getmembers(loaded, inspect.isclass)
            if value is not ApiHandler
            and issubclass(value, ApiHandler)
            and value.__module__ == spec.name
        ]
        if len(classes) != 1:
            raise ValueError("Plugin API module must define one ApiHandler")
        cls = classes[0]
        method = operation.get("httpMethod", "POST")
        if method not in cls.get_methods():
            return {
                "message": "Method not allowed",
                "breakLoopRequested": False,
                "additional": {
                    "api": {
                        "status": 405,
                        "body": "Method not allowed",
                        "contentType": "text/plain",
                    }
                },
            }
        app = Flask(request["plugin"])
        with app.test_request_context(
            "/api/plugins/" + request["plugin"] + "/" + file.stem,
            method=method,
            json=operation["input"],
        ):
            response = await cls(app, threading.RLock()).process(
                operation["input"], flask_request
            )
            if isinstance(response, ApiResponse):
                if response.direct_passthrough:
                    response.direct_passthrough = False
                body = response.get_data()
                import base64

                api = {
                    "status": response.status_code,
                    "bodyBase64": base64.b64encode(body).decode(),
                    "contentType": response.content_type,
                }
                response.close()
            else:
                api = {
                    "status": 200,
                    "body": response,
                    "contentType": "application/json",
                }
        return {
            "message": "Original plugin API completed",
            "breakLoopRequested": False,
            "additional": {"api": api},
        }
    if operation["kind"] == "hook":
        spec = importlib.util.spec_from_file_location(
            "usr.plugins." + request["plugin"] + ".hooks", file
        )
        loaded = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = loaded
        spec.loader.exec_module(loaded)
        AgentContext.current().agent0._last_hook = loaded
        callback = getattr(loaded, operation["method"])
        result = callback(**operation["input"])
        if inspect.isawaitable(result):
            result = await result
        if result is False or (isinstance(result, dict) and result.get("ok") is False):
            raise RuntimeError("Lifecycle hook reported failure: " + str(result))
        if isinstance(result, int) and not isinstance(result, bool) and result != 0:
            raise RuntimeError("Lifecycle hook failed with status " + str(result))
        return {
            "message": "Original lifecycle " + operation["method"] + " completed",
            "breakLoopRequested": False,
            "additional": {"result": result},
        }
    command = (
        [sys.executable, str(file)] if file.suffix == ".py" else ["bash", str(file)]
    )
    process = await asyncio.create_subprocess_exec(
        *command, *operation["input"].get("argv", []), cwd=root
    )
    if await process.wait() != 0:
        raise RuntimeError("Original preparation script failed")
    return {
        "message": "Original preparation script completed",
        "breakLoopRequested": False,
        "additional": None,
    }


async def run_tool(request, root):
    with contextlib.redirect_stderr(
        RedactedStream(sys.stderr)
    ), contextlib.redirect_stdout(RedactedStream(sys.stderr)):
        install_runtime(request, root)
        agent = Agent(request, root)
        if request.get("operation"):
            value = await run_operation(request, root)
            save_receipt(root, redact_plugin_result(value, agent))
            if not request.get("defer_data_commit") and (
                request["operation"]["kind"] != "service"
                or value["additional"]["service"]["phase"] == "ready"
            ):
                commit_data_version(root)
            return
        cls = load_tool_class(request["plugin"], request["tool"], root)
        tool = cls(
            agent=agent,
            name=request["tool"],
            method=request.get("method"),
            args=request["args"],
            message="",
            loop_data=agent.loop_data,
        )
        agent.loop_data.current_tool = tool
        await tool.before_execution(**request["args"])
        response = await tool.execute(**request["args"])
        if not isinstance(response, Response) or not isinstance(response.message, str):
            raise TypeError(
                "Plugin tool must return helpers.tool.Response with a text message"
            )
        await tool.after_execution(response, **request["args"])
    save_receipt(
        root,
        redact_plugin_result(
            {
                "message": response.message,
                "breakLoopRequested": response.break_loop,
                "additional": response.additional,
            },
            agent,
        ),
    )
    commit_data_version(root)


def main():
    request = json.load(sys.stdin)
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", request["plugin"]) or (
        not request.get("operation")
        and not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,100}", request["tool"])
    ):
        raise ValueError("Invalid plugin or tool name")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", request["context_id"]):
        raise ValueError("Invalid task context")
    root = Path(__file__).resolve().parent
    if request.get("runtime") in (2, 3) and "--prepared" not in sys.argv:
        try:
            python = prepare_python(request, root)
        except (
            OSError,
            RuntimeError,
            subprocess.CalledProcessError,
            subprocess.TimeoutExpired,
        ) as error:
            save_receipt(
                root,
                {
                    "ok": False,
                    "rejectedBeforeEffect": True,
                    "phase": "prepare",
                    "message": str(error),
                    "breakLoopRequested": False,
                    "additional": None,
                },
            )
            return
        if python:
            process = subprocess.run(
                [str(python), str(Path(__file__).resolve()), "--prepared"],
                input=json.dumps(request),
                text=True,
            )
            raise SystemExit(process.returncode)
    if "--service-worker" in sys.argv:
        from importlib.util import spec_from_file_location, module_from_spec

        spec = spec_from_file_location(
            "pa_service_driver", root / ".pa-runtime/helpers/services.py"
        )
        loaded = module_from_spec(spec)
        spec.loader.exec_module(loaded)
        asyncio.run(loaded.drive(request, root, sys.modules[__name__]))
    else:
        try:
            asyncio.run(run_tool(request, root))
        finally:
            if (
                os.geteuid() == 0
                and request.get("operation", {}).get("kind") == "script"
            ):
                import pwd

                owner = pwd.getpwnam("agent")
                for base, folders, names in os.walk(root):
                    for name in [
                        base,
                        *[os.path.join(base, name) for name in folders + names],
                    ]:
                        os.chown(
                            name, owner.pw_uid, owner.pw_gid, follow_symlinks=False
                        )


if __name__ == "__main__":
    main()
