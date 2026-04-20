"""Tests for highlight detection via arousal z-score."""

from __future__ import annotations

import json
from pathlib import Path

from src.usecase.detect_highlights import (
    ALGORITHM_NAME,
    DEFAULT_MERGE_GAP_MS,
    DEFAULT_MIN_DURATION_MS,
    DEFAULT_THRESHOLD_Z,
    compute_highlights,
    detect_highlights,
)


def _seg(start_ms: int, end_ms: int, arousal: float) -> dict:
    """Build a segment dict in emotion.json format."""
    return {
        "start_ms": start_ms,
        "end_ms": end_ms,
        "emotion": {"arousal": arousal, "dominance": 0.5, "valence": 0.5},
        "speaker_id": None,
    }


def test_empty_segments_returns_no_highlights() -> None:
    result = compute_highlights(
        [],
        threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert result.algorithm == ALGORITHM_NAME
    assert result.highlights == []
    assert result.stats["segment_count"] == 0


def test_uniform_arousal_returns_no_highlights() -> None:
    """std == 0 のケースで z-score が定義できないため 0 件。"""
    segments = [_seg(i * 1000, i * 1000 + 900, 0.5) for i in range(10)]
    result = compute_highlights(
        segments,
        threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert result.highlights == []
    assert result.stats["arousal_std"] == 0.0
    assert result.stats["segment_count"] == 10


def test_single_peak_segment_shorter_than_min_duration_is_dropped() -> None:
    """単独のピークセグメントが min_duration_ms 未満なら除外される。"""
    segments = [
        _seg(0, 500, 0.2),
        _seg(500, 1000, 0.2),
        _seg(1000, 1500, 0.2),
        _seg(1500, 1800, 0.9),
        _seg(1800, 2300, 0.2),
        _seg(2300, 2800, 0.2),
        _seg(2800, 3300, 0.2),
    ]
    result = compute_highlights(
        segments,
        threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=0,
    )
    assert result.highlights == []


def test_detects_sustained_high_arousal_region() -> None:
    """連続して高 arousal なら 1 件の highlight にマージされる。"""
    segments = [
        _seg(0, 1000, 0.2),
        _seg(1000, 2000, 0.2),
        _seg(2000, 3000, 0.9),
        _seg(3000, 4000, 0.9),
        _seg(4000, 5000, 0.9),
        _seg(5000, 6000, 0.2),
        _seg(6000, 7000, 0.2),
    ]
    result = compute_highlights(
        segments,
        threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert len(result.highlights) == 1
    h = result.highlights[0]
    assert h.start_ms == 2000
    assert h.end_ms == 5000
    assert h.segment_count == 3
    assert h.arousal_max == 0.9
    assert h.arousal_mean == 0.9
    assert h.z_score_max > 1.0


def test_distant_peaks_become_separate_highlights() -> None:
    """ギャップが merge_gap_ms を超えたら別 highlight になる。"""
    segments = [
        _seg(0, 1500, 0.9),
        _seg(1500, 2000, 0.2),
        _seg(2000, 3000, 0.2),
        _seg(3000, 4000, 0.2),
        _seg(4000, 5500, 0.9),
        _seg(5500, 6000, 0.2),
    ]
    result = compute_highlights(
        segments,
        threshold_z=0.5,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert len(result.highlights) == 2
    assert result.highlights[0].start_ms == 0
    assert result.highlights[0].end_ms == 1500
    assert result.highlights[1].start_ms == 4000
    assert result.highlights[1].end_ms == 5500


def test_close_peaks_merge_within_gap() -> None:
    """ギャップが merge_gap_ms 以下なら同一 highlight にまとまる。"""
    segments = [
        _seg(0, 1000, 0.2),
        _seg(1000, 2000, 0.9),
        _seg(2000, 2300, 0.2),
        _seg(2300, 3300, 0.9),
        _seg(3300, 4300, 0.2),
    ]
    result = compute_highlights(
        segments,
        threshold_z=0.5,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert len(result.highlights) == 1
    assert result.highlights[0].start_ms == 1000
    assert result.highlights[0].end_ms == 3300
    assert result.highlights[0].segment_count == 2


def test_stats_report_mean_std_count() -> None:
    segments = [_seg(i * 1000, i * 1000 + 900, v) for i, v in enumerate([0.1, 0.3, 0.5, 0.7, 0.9])]
    result = compute_highlights(
        segments,
        threshold_z=1.0,
        min_duration_ms=100,
        merge_gap_ms=0,
    )
    assert result.stats["segment_count"] == 5
    assert result.stats["arousal_mean"] == 0.5
    assert result.stats["arousal_std"] > 0


def test_result_is_json_serializable(tmp_path: Path) -> None:
    segments = [
        _seg(0, 1000, 0.2),
        _seg(1000, 2500, 0.95),
        _seg(2500, 3500, 0.2),
    ]
    result = compute_highlights(
        segments,
        threshold_z=0.5,
        min_duration_ms=1000,
        merge_gap_ms=0,
    )
    as_dict = result.to_dict()
    dumped = json.dumps(as_dict, ensure_ascii=False)
    reloaded = json.loads(dumped)
    assert reloaded["algorithm"] == ALGORITHM_NAME
    assert reloaded["parameters"]["threshold_z"] == 0.5
    assert "highlights" in reloaded
    assert all("start_ms" in h for h in reloaded["highlights"])


def test_detect_highlights_writes_file(tmp_path: Path) -> None:
    emotion_data = {
        "model": "test-model",
        "segments": [
            _seg(0, 1000, 0.2),
            _seg(1000, 2500, 0.95),
            _seg(2500, 3500, 0.2),
        ],
    }
    emotion_path = tmp_path / "emotion.json"
    emotion_path.write_text(json.dumps(emotion_data), encoding="utf-8")

    artifacts = detect_highlights(emotion_path, tmp_path)

    out_path = tmp_path / "highlights.json"
    assert out_path.exists()
    assert artifacts == {"highlights": str(out_path)}
    loaded = json.loads(out_path.read_text(encoding="utf-8"))
    assert loaded["algorithm"] == ALGORITHM_NAME
    assert loaded["parameters"]["threshold_z"] == DEFAULT_THRESHOLD_Z
    assert loaded["parameters"]["min_duration_ms"] == DEFAULT_MIN_DURATION_MS
    assert loaded["parameters"]["merge_gap_ms"] == DEFAULT_MERGE_GAP_MS
    assert isinstance(loaded["highlights"], list)
    assert len(loaded["highlights"]) >= 1
