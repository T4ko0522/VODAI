"""Tests for src.job_loop._validate_input / _build_result_prefix."""

from __future__ import annotations

import sys
from unittest import mock

import pytest

# Mock heavy transitive imports (mistralai chain) before importing the module under test.
sys.modules["src.pipeline.runner"] = mock.MagicMock()

from src.job_loop import _build_result_prefix, _validate_input  # noqa: E402


class TestValidateInput:
    """Tests for _validate_input."""

    def test_valid_input_minimal(self) -> None:
        """file_key only -> overrides default to None."""
        job_input = _validate_input(
            {
                "file_key": "artifacts/user-1/project-1/xyz/public/media/video.mp4",
            }
        )
        assert job_input.file_key == "artifacts/user-1/project-1/xyz/public/media/video.mp4"
        assert job_input.asr_backend is None
        assert job_input.context_bias is None

    def test_missing_file_key(self) -> None:
        """Raises ValueError when file_key is missing."""
        with pytest.raises(ValueError, match="file_key"):
            _validate_input({})

    def test_empty_file_key(self) -> None:
        """Raises ValueError when file_key is empty."""
        with pytest.raises(ValueError, match="file_key"):
            _validate_input({"file_key": ""})

    def test_ignores_unknown_fields(self) -> None:
        """Extra fields are ignored."""
        job_input = _validate_input(
            {
                "file_key": "raw/user-1/project-1/clip.mp4",
                "legacy_asset_id": "a-1",
            }
        )
        assert job_input.file_key == "raw/user-1/project-1/clip.mp4"
        assert job_input.asr_backend is None

    def test_asr_backend_voxtral_override(self) -> None:
        job_input = _validate_input(
            {"file_key": "raw/u/p/clip.mp4", "asr_backend": "voxtral"}
        )
        assert job_input.asr_backend == "voxtral"

    def test_asr_backend_chirp_override(self) -> None:
        job_input = _validate_input(
            {"file_key": "raw/u/p/clip.mp4", "asr_backend": "chirp"}
        )
        assert job_input.asr_backend == "chirp"

    def test_asr_backend_invalid_value_rejected(self) -> None:
        with pytest.raises(ValueError, match="asr_backend"):
            _validate_input({"file_key": "raw/u/p/clip.mp4", "asr_backend": "whisper"})

    def test_asr_backend_non_string_rejected(self) -> None:
        with pytest.raises(ValueError, match="asr_backend"):
            _validate_input({"file_key": "raw/u/p/clip.mp4", "asr_backend": 1})

    def test_context_bias_list_accepted(self) -> None:
        job_input = _validate_input(
            {
                "file_key": "raw/u/p/clip.mp4",
                "context_bias": ["VODAI", "Voxtral"],
            }
        )
        assert job_input.context_bias == ["VODAI", "Voxtral"]

    def test_context_bias_non_list_rejected(self) -> None:
        with pytest.raises(ValueError, match="context_bias"):
            _validate_input({"file_key": "raw/u/p/clip.mp4", "context_bias": "VODAI"})

    def test_context_bias_non_string_element_rejected(self) -> None:
        with pytest.raises(ValueError, match="context_bias"):
            _validate_input({"file_key": "raw/u/p/clip.mp4", "context_bias": ["ok", 42]})


class TestBuildResultPrefix:
    """Tests for _build_result_prefix."""

    def test_builds_expected_prefix(self) -> None:
        assert (
            _build_result_prefix("user-1", "project-1", "job-42")
            == "analysis/user-1/project-1/job-42"
        )

    def test_job_id_isolates_runs(self) -> None:
        first = _build_result_prefix("u", "p", "job-a")
        second = _build_result_prefix("u", "p", "job-b")
        assert first != second
