"""Tests for src.utils.retry."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from src.errors import PermanentError, TransientError
from src.utils.retry import retry_on_transient


class TestRetryOnTransient:
    """Tests for retry_on_transient."""

    def test_success_first_try(self) -> None:
        """Returns immediately on success."""
        result = retry_on_transient(lambda: 42, max_retries=3)
        assert result == 42

    @patch("src.utils.retry.time.sleep")
    def test_retries_on_transient(self, mock_sleep: object) -> None:
        """Retries and succeeds on later attempt."""
        call_count = 0

        def _flaky() -> str:
            nonlocal call_count
            call_count += 1
            if call_count < 3:
                raise TransientError("timeout", step="test")
            return "ok"

        result = retry_on_transient(_flaky, max_retries=3, base_delay_sec=0.1)
        assert result == "ok"
        assert call_count == 3

    @patch("src.utils.retry.time.sleep")
    def test_exhausts_retries(self, mock_sleep: object) -> None:
        """Raises TransientError after all retries exhausted."""

        def _always_fails() -> None:
            raise TransientError("down", step="test")

        with pytest.raises(TransientError, match="down"):
            retry_on_transient(_always_fails, max_retries=2, base_delay_sec=0.01)

    def test_permanent_not_retried(self) -> None:
        """PermanentError propagates immediately without retry."""
        call_count = 0

        def _permanent() -> None:
            nonlocal call_count
            call_count += 1
            raise PermanentError("bad key", step="auth")

        with pytest.raises(PermanentError, match="bad key"):
            retry_on_transient(_permanent, max_retries=3)

        assert call_count == 1

    def test_non_worker_error_propagates(self) -> None:
        """Non-WorkerError exceptions propagate without retry."""
        call_count = 0

        def _unexpected() -> None:
            nonlocal call_count
            call_count += 1
            raise RuntimeError("unexpected")

        with pytest.raises(RuntimeError, match="unexpected"):
            retry_on_transient(_unexpected, max_retries=3)

        assert call_count == 1

    @patch("src.utils.retry.time.sleep")
    def test_exponential_backoff_delays(self, mock_sleep: object) -> None:
        """Verifies exponential backoff delay values."""
        attempt = 0

        def _fail_twice() -> str:
            nonlocal attempt
            attempt += 1
            if attempt <= 2:
                raise TransientError("retry me")
            return "done"

        retry_on_transient(_fail_twice, max_retries=3, base_delay_sec=1.0, max_delay_sec=10.0)
        # attempt 1 fails → sleep(1.0), attempt 2 fails → sleep(2.0), attempt 3 succeeds
        assert mock_sleep.call_count == 2  # type: ignore[union-attr]
        assert mock_sleep.call_args_list[0][0][0] == pytest.approx(1.0)  # type: ignore[union-attr]
        assert mock_sleep.call_args_list[1][0][0] == pytest.approx(2.0)  # type: ignore[union-attr]

    @patch("src.utils.retry.time.sleep")
    def test_max_delay_capped(self, mock_sleep: object) -> None:
        """Delay is capped at max_delay_sec."""
        attempt = 0

        def _fail_many() -> str:
            nonlocal attempt
            attempt += 1
            if attempt <= 5:
                raise TransientError("slow")
            return "ok"

        retry_on_transient(
            _fail_many, max_retries=5, base_delay_sec=1.0, max_delay_sec=5.0
        )
        # Delays: 1, 2, 4, 5(capped), 5(capped)
        delays = [call[0][0] for call in mock_sleep.call_args_list]  # type: ignore[union-attr]
        assert delays == pytest.approx([1.0, 2.0, 4.0, 5.0, 5.0])
