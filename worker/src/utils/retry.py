"""Exponential backoff retry for transient failures."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable

from src.errors import PermanentError, TransientError

logger = logging.getLogger(__name__)


def retry_on_transient[T](
    fn: Callable[[], T],
    *,
    max_retries: int = 3,
    base_delay_sec: float = 1.0,
    max_delay_sec: float = 30.0,
    step: str = "",
) -> T:
    """Call *fn* with exponential backoff on TransientError.

    - TransientError: retry up to *max_retries* times.
    - PermanentError / other exceptions: propagate immediately.

    Returns the result of *fn* on success.
    Raises the last TransientError if all retries are exhausted.
    """
    last_error: TransientError | None = None

    for attempt in range(1, max_retries + 2):  # attempt 1 .. max_retries+1
        try:
            return fn()
        except PermanentError:
            raise
        except TransientError as exc:
            last_error = exc
            if attempt > max_retries:
                break
            delay = min(base_delay_sec * (2 ** (attempt - 1)), max_delay_sec)
            logger.warning(
                "transient error (attempt %d/%d, retry in %.1fs): step=%s error=%s",
                attempt,
                max_retries + 1,
                delay,
                step or exc.step,
                exc,
            )
            time.sleep(delay)

    # ループ仕様上ここに到達するときは TransientError を 1 回以上捕捉済みだが、
    # `assert` は `python -O` で消えてしまうため runtime check で防御する。
    if last_error is None:
        msg = "retry_on_transient reached exhaustion path without a TransientError"
        raise RuntimeError(msg)
    logger.error(
        "all retries exhausted: step=%s retries=%d error=%s",
        step or last_error.step,
        max_retries,
        last_error,
    )
    raise last_error
