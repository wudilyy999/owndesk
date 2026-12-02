"""Original ApiHandler contract, hosted by OwnDesk's authenticated API routes.

Agent Zero interface: agent0ai/agent-zero (MIT), a6e41ca5.
Flask constructs the actual Request/Response and serves packaged API classes.
"""

from abc import abstractmethod
import json
from flask import (
    Flask,
    Request,
    Response as FlaskResponse,
    jsonify,
    send_file,
    redirect,
)


class Response(FlaskResponse):
    def __init__(self, response=None, *args, **kwargs):
        if isinstance(response, (dict, list)):
            response = json.dumps(response, ensure_ascii=False)
            kwargs.setdefault("mimetype", "application/json")
        super().__init__(response, *args, **kwargs)


Input = dict
Output = dict | Response


class ApiHandler:
    def __init__(self, app, thread_lock):
        self.app, self.thread_lock = app, thread_lock

    @classmethod
    def requires_loopback(cls):
        return False

    @classmethod
    def requires_api_key(cls):
        return False

    @classmethod
    def requires_auth(cls):
        return True

    @classmethod
    def requires_csrf(cls):
        return cls.requires_auth()

    @classmethod
    def get_methods(cls):
        return ["POST"]

    @abstractmethod
    async def process(self, input, request):
        pass

    def use_context(self, ctxid, create_if_not_exists=True):
        from agent import AgentContext

        context = AgentContext.get(ctxid)
        if context is None:
            raise ValueError("Unknown OwnDesk conversation context")
        return context
