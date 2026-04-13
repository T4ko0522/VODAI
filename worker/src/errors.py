"""Worker error hierarchy: transient vs permanent classification."""

from __future__ import annotations


class WorkerError(Exception):
    """Base exception for all worker errors."""

    def __init__(self, message: str, *, step: str = "") -> None:
        super().__init__(message)
        self.step = step


class TransientError(WorkerError):
    """Retriable failure (network timeout, rate limit, temporary outage).

    The caller should retry with exponential backoff.
    """


class PermanentError(WorkerError):
    """Non-retriable failure (invalid input, auth, missing config).

    Retrying will not help; the job should be marked as failed immediately.
    """
