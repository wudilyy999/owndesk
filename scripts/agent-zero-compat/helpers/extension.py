"""Agent Zero Extension contract on the current pinned plugin package.

Extension base contract from agent0ai/agent-zero a6e41ca5 (MIT).
OwnDesk emits explicit durable events; callback failures remain visible.
"""

from abc import abstractmethod
import importlib.util
import inspect
from pathlib import Path
import sys


class Extension:
    def __init__(self, agent, **kwargs):
        self.agent, self.kwargs = agent, kwargs

    @abstractmethod
    def execute(self, **kwargs):
        pass


def classes(extension_point, agent):
    folder = (agent.root / "extensions/python" / extension_point).resolve()
    if not folder.is_relative_to(agent.root):
        raise ValueError("Extension path escaped its plugin")
    result = []
    for file in sorted(folder.glob("*.py")):
        if file.name.startswith("__"):
            continue
        name = (
            "usr.plugins."
            + agent.root.parent.name
            + ".extensions."
            + extension_point.replace("/", ".")
            + "."
            + file.stem
        )
        spec = importlib.util.spec_from_file_location(name, file)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        result.extend(
            value
            for _, value in inspect.getmembers(module, inspect.isclass)
            if value is not Extension
            and issubclass(value, Extension)
            and value.__module__ == name
        )
    return result


async def call_extensions_async(extension_point, agent=None, **kwargs):
    if agent is None:
        from agent import AgentContext

        agent = AgentContext.current().agent0
    for cls in classes(extension_point, agent):
        result = cls(agent=agent).execute(**kwargs)
        if inspect.isawaitable(result):
            await result


def call_extensions_sync(extension_point, agent=None, **kwargs):
    if agent is None:
        from agent import AgentContext

        agent = AgentContext.current().agent0
    for cls in classes(extension_point, agent):
        result = cls(agent=agent).execute(**kwargs)
        if inspect.isawaitable(result):
            raise ValueError("Async extension requires an async event")
