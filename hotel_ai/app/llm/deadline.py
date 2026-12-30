"""Time budgets.

A Deadline starts when the request arrives and is shared by everything that
request does. Model calls run through `call_within`, which stops waiting when
the budget runs out even if the provider is still sending bytes.
"""

from __future__ import annotations

import contextvars
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

# Bounded on purpose: when a provider hangs, further calls queue, run out of
# budget and fall back to rules instead of piling up threads.
_pool = ThreadPoolExecutor(max_workers=32, thread_name_prefix="model")

_current: contextvars.ContextVar[Deadline | None] = contextvars.ContextVar("deadline", default=None)


class BudgetExceeded(TimeoutError):
    """The request has no time left for a model call."""


class Deadline:
    def __init__(self, seconds: float) -> None:
        self._ends_at = time.monotonic() + seconds

    def remaining(self) -> float:
        return max(0.0, self._ends_at - time.monotonic())


def remaining_seconds(default: float) -> float:
    """Time left in the current call, or `default` outside one."""
    deadline = _current.get()
    return default if deadline is None else deadline.remaining()


def call_within[T](deadline: Deadline, call: Callable[[], T], reserve: float = 0.1) -> T:
    """Run `call` in a worker thread and give up when the budget is spent.

    `reserve` is kept back so the caller can still build and send a fallback.
    """
    available = deadline.remaining() - reserve
    if available <= 0.05:
        raise BudgetExceeded
    context = contextvars.copy_context()
    context.run(_current.set, Deadline(available))
    future = _pool.submit(context.run, call)
    try:
        return future.result(timeout=available)
    except TimeoutError as error:
        future.cancel()
        raise BudgetExceeded from error
