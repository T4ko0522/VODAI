"""Tests for highlight detection via arousal / volume z-score."""

from __future__ import annotations

import json
from pathlib import Path

from src.usecase.detect_highlights import (
    ALGORITHM_NAME,
    DEFAULT_MERGE_GAP_MS,
    DEFAULT_MIN_DURATION_MS,
    DEFAULT_THRESHOLD_Z,
    DEFAULT_VOLUME_THRESHOLD_Z,
    compute_highlights,
    detect_highlights,
)


def _seg(
    start_ms: int,
    end_ms: int,
    arousal: float,
    rms: float = 0.1,
) -> dict:
    """Build a segment dict in emotion.json format."""
    return {
        "start_ms": start_ms,
        "end_ms": end_ms,
        "emotion": {"arousal": arousal, "dominance": 0.5, "valence": 0.5},
        "rms": rms,
        "speaker_id": None,
    }


def test_empty_segments_returns_no_highlights() -> None:
    result = compute_highlights(
        [],
        threshold_z=1.0,
        volume_threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert result.algorithm == ALGORITHM_NAME
    assert result.highlights == []
    assert result.stats["segment_count"] == 0


def test_uniform_arousal_and_volume_returns_no_highlights() -> None:
    """arousal も rms も std == 0 のケース。"""
    segments = [_seg(i * 1000, i * 1000 + 900, 0.5, rms=0.1) for i in range(10)]
    result = compute_highlights(
        segments,
        threshold_z=1.0,
        volume_threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    assert result.highlights == []
    assert result.stats["arousal_std"] == 0.0
    assert result.stats["rms_std"] == 0.0
    assert result.stats["segment_count"] == 10


def test_detects_sustained_high_arousal_region() -> None:
    """連続して高 arousal なら source=arousal の 1 件にマージされる。"""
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
        volume_threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    arousal_highlights = [h for h in result.highlights if h.source == "arousal"]
    volume_highlights = [h for h in result.highlights if h.source == "volume"]
    assert len(arousal_highlights) == 1
    assert volume_highlights == []
    h = arousal_highlights[0]
    assert h.start_ms == 2000
    assert h.end_ms == 5000
    assert h.segment_count == 3
    assert h.metric_max == 0.9
    assert h.metric_mean == 0.9
    assert h.z_score_max > 1.0


def test_detects_sustained_high_volume_region() -> None:
    """arousal は平坦でも音量が大きい区間は source=volume の highlight になる。"""
    segments = [
        _seg(0, 1000, 0.5, rms=0.05),
        _seg(1000, 2000, 0.5, rms=0.05),
        _seg(2000, 3000, 0.5, rms=0.5),
        _seg(3000, 4000, 0.5, rms=0.5),
        _seg(4000, 5000, 0.5, rms=0.5),
        _seg(5000, 6000, 0.5, rms=0.05),
        _seg(6000, 7000, 0.5, rms=0.05),
    ]
    result = compute_highlights(
        segments,
        threshold_z=1.0,
        volume_threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=500,
    )
    arousal_highlights = [h for h in result.highlights if h.source == "arousal"]
    volume_highlights = [h for h in result.highlights if h.source == "volume"]
    assert arousal_highlights == []
    assert len(volume_highlights) == 1
    h = volume_highlights[0]
    assert h.start_ms == 2000
    assert h.end_ms == 5000
    assert h.metric_max == 0.5
    assert h.segment_count == 3
    assert h.z_score_max > 1.0


def test_arousal_and_volume_produce_separate_highlights() -> None:
    """時間帯が異なる arousal ピークと volume ピークは別 highlight として両方残る。"""
    segments = [
        # 序盤: 感情ピーク (arousal 高, 音量低)
        _seg(0, 1000, 0.9, rms=0.05),
        _seg(1000, 2000, 0.9, rms=0.05),
        # 谷
        _seg(2000, 3000, 0.2, rms=0.05),
        _seg(3000, 4000, 0.2, rms=0.05),
        _seg(4000, 5000, 0.2, rms=0.05),
        # 後半: 音量ピーク (arousal 低, 音量高)
        _seg(5000, 6000, 0.2, rms=0.5),
        _seg(6000, 7000, 0.2, rms=0.5),
    ]
    result = compute_highlights(
        segments,
        threshold_z=0.5,
        volume_threshold_z=0.5,
        min_duration_ms=500,
        merge_gap_ms=200,
    )
    arousal_highlights = [h for h in result.highlights if h.source == "arousal"]
    volume_highlights = [h for h in result.highlights if h.source == "volume"]
    assert len(arousal_highlights) == 1
    assert len(volume_highlights) == 1
    assert arousal_highlights[0].start_ms == 0
    assert arousal_highlights[0].end_ms == 2000
    assert volume_highlights[0].start_ms == 5000
    assert volume_highlights[0].end_ms == 7000


def test_simultaneous_arousal_and_volume_keep_both_sources() -> None:
    """同じ区間で両方高い場合でも、source ごとに別レコードとして保持する。"""
    segments = [
        _seg(0, 1000, 0.2, rms=0.05),
        _seg(1000, 2000, 0.2, rms=0.05),
        _seg(2000, 3000, 0.9, rms=0.5),
        _seg(3000, 4000, 0.9, rms=0.5),
        _seg(4000, 5000, 0.2, rms=0.05),
        _seg(5000, 6000, 0.2, rms=0.05),
    ]
    result = compute_highlights(
        segments,
        threshold_z=0.5,
        volume_threshold_z=0.5,
        min_duration_ms=500,
        merge_gap_ms=200,
    )
    sources = sorted(h.source for h in result.highlights)
    assert sources == ["arousal", "volume"]
    arousal_h = next(h for h in result.highlights if h.source == "arousal")
    volume_h = next(h for h in result.highlights if h.source == "volume")
    assert arousal_h.start_ms == 2000
    assert arousal_h.end_ms == 4000
    assert volume_h.start_ms == 2000
    assert volume_h.end_ms == 4000


def test_single_peak_segment_shorter_than_min_duration_is_dropped() -> None:
    """単独のピークが min_duration_ms 未満なら arousal/volume ともに除外される。"""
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
        volume_threshold_z=1.0,
        min_duration_ms=1000,
        merge_gap_ms=0,
    )
    assert result.highlights == []


def test_result_is_json_serializable_with_source(tmp_path: Path) -> None:
    segments = [
        _seg(0, 1000, 0.2, rms=0.05),
        _seg(1000, 2500, 0.95, rms=0.5),
        _seg(2500, 3500, 0.2, rms=0.05),
    ]
    result = compute_highlights(
        segments,
        threshold_z=0.5,
        volume_threshold_z=0.5,
        min_duration_ms=1000,
        merge_gap_ms=0,
    )
    as_dict = result.to_dict()
    dumped = json.dumps(as_dict, ensure_ascii=False)
    reloaded = json.loads(dumped)
    assert reloaded["algorithm"] == ALGORITHM_NAME
    assert reloaded["parameters"]["threshold_z"] == 0.5
    assert reloaded["parameters"]["volume_threshold_z"] == 0.5
    assert "highlights" in reloaded
    for h in reloaded["highlights"]:
        assert h["source"] in ("arousal", "volume")
        assert "metric_max" in h
        assert "metric_mean" in h


def test_detect_highlights_writes_file(tmp_path: Path) -> None:
    emotion_data = {
        "model": "test-model",
        "segments": [
            _seg(0, 1000, 0.2, rms=0.05),
            _seg(1000, 2500, 0.95, rms=0.5),
            _seg(2500, 3500, 0.2, rms=0.05),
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
    assert loaded["parameters"]["volume_threshold_z"] == DEFAULT_VOLUME_THRESHOLD_Z
    assert loaded["parameters"]["min_duration_ms"] == DEFAULT_MIN_DURATION_MS
    assert loaded["parameters"]["merge_gap_ms"] == DEFAULT_MERGE_GAP_MS
    assert isinstance(loaded["highlights"], list)
