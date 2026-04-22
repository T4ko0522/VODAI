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

    def test_valid_input(self) -> None:
        """Returns file_key for valid input."""
        file_key = _validate_input(
            {
                "file_key": "artifacts/user-1/project-1/xyz/public/media/video.mp4",
            }
        )
        assert file_key == "artifacts/user-1/project-1/xyz/public/media/video.mp4"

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
        file_key = _validate_input(
            {
                "file_key": "raw/user-1/project-1/clip.mp4",
                "legacy_asset_id": "a-1",
            }
        )
        assert file_key == "raw/user-1/project-1/clip.mp4"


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
