"""Tests for merge.pattern.build_pattern."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from src.merge.pattern import build_pattern
from src.pipeline.types import RunnerConfig


def _setup(
    tmp_path: Path,
    *,
    segments: list[dict[str, Any]] | None = None,
    shots: list[dict[str, Any]] | None = None,
    silences: list[dict[str, Any]] | None = None,
    events: list[dict[str, Any]] | None = None,
) -> RunnerConfig:
    files: dict[str, dict[str, Any]] = {
        "transcript.json": {"segments": segments or []},
        "shots.json": {"shots": shots or []},
        "silence.json": {"silences": silences or []},
        "events.json": {"events": events or []},
    }
    for name, payload in files.items():
        (tmp_path / name).write_text(
            json.dumps(payload, ensure_ascii=False),
            encoding="utf-8",
        )
    return RunnerConfig(input_file=tmp_path / "in.mp4", out_dir=tmp_path)


def _read_pattern(tmp_path: Path) -> dict[str, Any]:
    return json.loads((tmp_path / "pattern.json").read_text(encoding="utf-8"))


class TestFeatures:
    def test_silence_ratio_and_avg_shot_length(self, tmp_path: Path) -> None:
        config = _setup(
            tmp_path,
            shots=[
                {"start_ms": 0, "end_ms": 4000},  # 4s
                {"start_ms": 4000, "end_ms": 10000},  # 6s
            ],
            silences=[
                {"start_ms": 0, "end_ms": 1000},  # 1s
                {"start_ms": 5000, "end_ms": 6500},  # 1.5s
            ],
            segments=[{"start_ms": 0, "end_ms": 1000}],
        )
        build_pattern(config, duration_ms=10_000)
        feats = _read_pattern(tmp_path)["features"]
        assert feats["silence_ratio"] == 0.25  # 2.5s / 10s
        assert feats["avg_shot_len_ms"] == 5000.0  # (4000 + 6000) / 2
        assert feats["shot_count"] == 2
        assert feats["segment_count"] == 1

    def test_zero_or_unknown_duration_yields_zero_ratio(
        self, tmp_path: Path
    ) -> None:
        config = _setup(
            tmp_path,
            silences=[{"start_ms": 0, "end_ms": 1000}],
        )
        build_pattern(config, duration_ms=None)
        assert _read_pattern(tmp_path)["features"]["silence_ratio"] == 0.0

    def test_no_shots_keeps_avg_zero(self, tmp_path: Path) -> None:
        config = _setup(tmp_path)
        build_pattern(config, duration_ms=5000)
        feats = _read_pattern(tmp_path)["features"]
        assert feats["avg_shot_len_ms"] == 0.0
        assert feats["shot_count"] == 0


class TestPatternId:
    def test_pattern_id_is_deterministic_for_same_inputs(
        self, tmp_path: Path
    ) -> None:
        config = _setup(
            tmp_path,
            shots=[{"start_ms": 0, "end_ms": 1000}],
            events=[{"type": "sfx", "start_ms": 0, "params": {}}],
        )
        build_pattern(config, duration_ms=1000)
        first = _read_pattern(tmp_path)["pattern_id"]
        build_pattern(config, duration_ms=1000)
        second = _read_pattern(tmp_path)["pattern_id"]
        assert first == second
        assert first.startswith("pat-")
        assert len(first) == len("pat-") + 12

    def test_pattern_id_changes_when_features_differ(
        self, tmp_path: Path
    ) -> None:
        config = _setup(
            tmp_path,
            shots=[{"start_ms": 0, "end_ms": 1000}],
        )
        build_pattern(config, duration_ms=1000)
        first = _read_pattern(tmp_path)["pattern_id"]

        # Re-write inputs with a different shot length → different features.
        (tmp_path / "shots.json").write_text(
            json.dumps({"shots": [{"start_ms": 0, "end_ms": 5000}]}),
            encoding="utf-8",
        )
        build_pattern(config, duration_ms=1000)
        second = _read_pattern(tmp_path)["pattern_id"]
        assert first != second


class TestPayloadShape:
    def test_payload_includes_version_and_events_passthrough(
        self, tmp_path: Path
    ) -> None:
        events = [{"type": "sfx", "start_ms": 100, "params": {"name": "x"}}]
        config = _setup(tmp_path, events=events)
        build_pattern(config, duration_ms=1000)
        data = _read_pattern(tmp_path)
        assert data["version"] == 1
        assert data["events"] == events
