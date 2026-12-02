"""Persist original plugin chat metadata through OwnDesk's canonical context store."""

import json
from pathlib import Path


def get_chat_folder_path(ctxid):
    return str(Path("/a0/usr/chats") / ctxid)


def get_chat_msg_files_folder(ctxid):
    return str(Path(get_chat_folder_path(ctxid)) / "messages")


def save_tmp_chat(context):
    context.host.call(
        "context.persist",
        {"id": context.id, "name": context.name, "data": dict(context.data)},
    )
    file = Path(get_chat_folder_path(context.id)) / "chat.json"
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_suffix(".partial")
    temporary.write_text(
        json.dumps(
            {"id": context.id, "name": context.name, "data": dict(context.data)},
            ensure_ascii=False,
        )
    )
    temporary.replace(file)


def save_tmp_chats():
    from agent import AgentContext

    for context in AgentContext.all():
        save_tmp_chat(context)


def remove_chat(ctxid):
    from agent import AgentContext

    current = AgentContext.current()
    current.host.call("context.remove", {"id": ctxid})
