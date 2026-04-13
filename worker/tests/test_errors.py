"""Tests for src.errors."""

from __future__ import annotations

from src.errors import PermanentError, TransientError, WorkerError


class TestErrorHierarchy:
    """Verify error class relationships and attributes."""

    def test_transient_is_worker_error(self) -> None:
        err = TransientError("network timeout", step="voxtral_transcribe")
        assert isinstance(err, WorkerError)
        assert isinstance(err, Exception)

    def test_permanent_is_worker_error(self) -> None:
        err = PermanentError("invalid api key", step="voxtral_transcribe")
        assert isinstance(err, WorkerError)
        assert isinstance(err, Exception)

    def test_transient_not_permanent(self) -> None:
        err = TransientError("timeout")
        assert not isinstance(err, PermanentError)

    def test_permanent_not_transient(self) -> None:
        err = PermanentError("bad input")
        assert not isinstance(err, TransientError)

    def test_step_attribute(self) -> None:
        err = TransientError("fail", step="phase2")
        assert err.step == "phase2"

    def test_step_default_empty(self) -> None:
        err = PermanentError("fail")
        assert err.step == ""

    def test_message_preserved(self) -> None:
        err = WorkerError("something broke", step="init")
        assert str(err) == "something broke"
