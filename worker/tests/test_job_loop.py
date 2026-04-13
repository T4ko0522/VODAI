"""Tests for src.job_loop._validate_input."""

from __future__ import annotations

import sys
from unittest import mock

import pytest

# Mock heavy transitive imports (mistralai chain) before importing the module under test.
sys.modules["src.pipeline.runner"] = mock.MagicMock()

from src.job_loop import _validate_input  # noqa: E402


class TestValidateInput:
    """Tests for _validate_input."""

    def test_valid_input(self) -> None:
        """Returns (asset_id, file_key) for valid input."""
        asset_id, file_key = _validate_input({
            "asset_id": "a-1",
            "file_key": "projects/p/assets/a-1/original.mp4",
        })
        assert asset_id == "a-1"
        assert file_key == "projects/p/assets/a-1/original.mp4"

    def test_missing_asset_id(self) -> None:
        """Raises ValueError when asset_id is missing."""
        with pytest.raises(ValueError, match="asset_id"):
            _validate_input({"file_key": "some/path"})

    def test_missing_file_key(self) -> None:
        """Raises ValueError when file_key is missing."""
        with pytest.raises(ValueError, match="file_key"):
            _validate_input({"asset_id": "a-1"})

    def test_empty_values(self) -> None:
        """Raises ValueError when values are empty strings."""
        with pytest.raises(ValueError):
            _validate_input({"asset_id": "", "file_key": ""})

    def test_empty_dict(self) -> None:
        """Raises ValueError for empty input dict."""
        with pytest.raises(ValueError):
            _validate_input({})
