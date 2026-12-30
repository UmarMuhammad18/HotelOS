"""Request middleware: trace ids and a request size limit."""

from __future__ import annotations

import json
import re
from contextvars import ContextVar
from uuid import uuid4

from starlette.types import ASGIApp, Message, Receive, Scope, Send

MAX_BODY_BYTES = 512 * 1024

_trace_id: ContextVar[str] = ContextVar("trace_id", default="")
_VALID_TRACE_ID = re.compile(r"[A-Za-z0-9._:-]{1,64}")


def get_trace_id() -> str:
    return _trace_id.get()


class RequestMiddleware:
    """Assign a trace id and refuse bodies over MAX_BODY_BYTES.

    An inbound X-Trace-Id is kept only when it looks like an id, because it is
    written to the logs and echoed in the response.
    """

    def __init__(self, app: ASGIApp) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return

        headers = {k.lower(): v for k, v in scope["headers"]}
        inbound = headers.get(b"x-trace-id", b"").decode("latin-1").strip()
        trace_id = inbound if _VALID_TRACE_ID.fullmatch(inbound) else uuid4().hex
        received = 0
        too_large = False

        async def limited_receive() -> Message:
            """Cut the body short at the limit. The refusal replaces the response."""
            nonlocal received, too_large
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > MAX_BODY_BYTES:
                    too_large = True
                    return {"type": "http.request", "body": b"", "more_body": False}
            return message

        async def traced_send(message: Message) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = [
                    *message.get("headers", []),
                    (b"x-trace-id", trace_id.encode()),
                ]
            await send(message)

        async def refuse() -> None:
            body = json.dumps({"detail": "request body too large"}).encode()
            await traced_send(
                {
                    "type": "http.response.start",
                    "status": 413,
                    "headers": [(b"content-type", b"application/json")],
                }
            )
            await traced_send({"type": "http.response.body", "body": body})

        token = _trace_id.set(trace_id)
        try:

            async def guarded_send(message: Message) -> None:
                if not too_large:
                    await traced_send(message)

            declared = headers.get(b"content-length", b"0")
            if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
                await refuse()
                return
            await self._app(scope, limited_receive, guarded_send)
            if too_large:
                await refuse()
        finally:
            _trace_id.reset(token)
