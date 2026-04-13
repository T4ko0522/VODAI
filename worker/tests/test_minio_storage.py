"""Tests for src.infra.minio_storage."""

from __future__ import annotations

from pathlib import Path
from unittest import mock

from src.infra.minio_storage import UPLOAD_TARGETS, upload_analysis_results


def test_upload_targets_are_json() -> None:
    """All upload targets are .json files."""
    for name in UPLOAD_TARGETS:
        assert name.endswith(".json"), f"{name} is not a .json file"


def test_upload_targets_include_key_artifacts() -> None:
    """Key pipeline artifacts are in the upload list."""
    expected = {"transcript.json", "emotion.json", "shots.json", "pattern.json", "meta.json"}
    assert expected.issubset(set(UPLOAD_TARGETS))


def test_upload_analysis_results_uploads_existing_files(tmp_path: Path) -> None:
    """Only existing files are uploaded; missing ones are skipped."""
    # Create some but not all target files
    (tmp_path / "transcript.json").write_text("{}")
    (tmp_path / "meta.json").write_text("{}")

    client = mock.MagicMock()
    uploaded = upload_analysis_results(client, "vodai", tmp_path, "analysis/u/p/a")

    assert len(uploaded) == 2
    assert "analysis/u/p/a/transcript.json" in uploaded
    assert "analysis/u/p/a/meta.json" in uploaded

    # Verify fput_object was called correctly
    assert client.fput_object.call_count == 2
    for call in client.fput_object.call_args_list:
        assert call[0][0] == "vodai"  # bucket
        assert call[1]["content_type"] == "application/json"


def test_upload_analysis_results_empty_dir(tmp_path: Path) -> None:
    """No uploads when output dir has no matching files."""
    client = mock.MagicMock()
    uploaded = upload_analysis_results(client, "vodai", tmp_path, "analysis/u/p/a")

    assert uploaded == []
    client.fput_object.assert_not_called()
