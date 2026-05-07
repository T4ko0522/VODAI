"""Tests for merge.events.build_events."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from src.merge.events import build_events
from src.pipeline.types import RunnerConfig


def _write(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def _setup(
    tmp_path: Path,
    *,
    transcript_segments: list[dict[str, Any]] | None = None,
    shots: list[dict[str, Any]] | None = None,
    silences: list[dict[str, Any]] | None = None,
) -> RunnerConfig:
    _write(tmp_path / "transcript.json", {"segments": transcript_segments or []})
    _write(tmp_path / "shots.json", {"shots": shots or []})
    _write(tmp_path / "silence.json", {"silences": silences or []})
    return RunnerConfig(input_file=tmp_path / "in.mp4", out_dir=tmp_path)


class TestSilenceTrim:
    def test_silences_under_700ms_are_skipped(self, tmp_path: Path) -> None:
        config = _setup(
            tmp_path,
            silences=[
                {"start_ms": 1000, "end_ms": 1500},  # 500ms — below threshold
                {"start_ms": 3000, "end_ms": 4000},  # 1000ms — kept
                {"start_ms": 5000, "end_ms": 5699},  # 699ms — boundary, skipped
                {"start_ms": 6000, "end_ms": 6700},  # 700ms — boundary, kept
            ],
        )
        build_events(config)
        events = json.loads((tmp_path / "events.json").read_text(encoding="utf-8"))[
            "events"
        ]
        trims = [e for e in events if e["type"] == "trim_silence"]
        assert [e["start_ms"] for e in trims] == [3000, 6000]
        for trim in trims:
            assert trim["params"] == {"min_trim_ms": 700}


class TestSfxTriggers:
    def test_sfx_emitted_at_each_unique_shot_and_segment_start(
        self, tmp_path: Path
    ) -> None:
        config = _setup(
            tmp_path,
            shots=[
                {"start_ms": 0, "end_ms": 1000},
                {"start_ms": 2500, "end_ms": 5000},
            ],
            transcript_segments=[
                {"start_ms": 1000, "end_ms": 2000},
                {"start_ms": 2500, "end_ms": 3000},  # duplicate w/ shot
            ],
        )
        build_events(config)
        events = json.loads((tmp_path / "events.json").read_text(encoding="utf-8"))[
            "events"
        ]
        sfx = [e for e in events if e["type"] == "sfx"]
        # 0 (shot), 1000 (segment), 2500 (shot+segment dedup) → 3 unique points.
        assert [e["start_ms"] for e in sfx] == [0, 1000, 2500]
        for entry in sfx:
            assert entry["params"] == {"name": "cut_soft", "gain_db": -6.0}


class TestEventOrdering:
    def test_events_sorted_by_start_then_type(self, tmp_path: Path) -> None:
        config = _setup(
            tmp_path,
            shots=[{"start_ms": 1500, "end_ms": 3000}],
            silences=[
                {"start_ms": 1500, "end_ms": 2300},  # 800ms trim_silence
            ],
        )
        build_events(config)
        events = json.loads((tmp_path / "events.json").read_text(encoding="utf-8"))[
            "events"
        ]
        same_time = [e for e in events if e["start_ms"] == 1500]
        # Sort key is (start_ms, type, ...); "sfx" < "trim_silence" alphabetically.
        assert [e["type"] for e in same_time] == ["sfx", "trim_silence"]


class TestEmpty:
    def test_no_inputs_writes_empty_events(self, tmp_path: Path) -> None:
        config = _setup(tmp_path)
        artifacts = build_events(config)
        events_path = tmp_path / "events.json"
        assert artifacts == {"events": str(events_path)}
        data = json.loads(events_path.read_text(encoding="utf-8"))
        assert data == {"events": []}
