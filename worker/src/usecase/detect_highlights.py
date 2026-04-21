"""Detect highlight regions from emotion.json using arousal / volume z-score.

盛り上がり検出は次の 2 経路を独立に走らせ、それぞれ source フィールド付きの
Highlight として返す:

  - source="arousal": emotion.arousal の z-score が threshold_z 以上
  - source="volume" : rms の z-score が volume_threshold_z 以上

同時刻で両方が立った場合でも、source ごとに別レコードとして保持する
（下流で色分け / 意味付けできるように）。
"""

from __future__ import annotations

import json
import logging
import math
from pathlib import Path
from typing import Any

from src.domain.highlights import Highlight, HighlightResult

logger = logging.getLogger(__name__)

ALGORITHM_NAME = "arousal_volume_zscore"
DEFAULT_THRESHOLD_Z = 1.0
DEFAULT_VOLUME_THRESHOLD_Z = 1.0
DEFAULT_MIN_DURATION_MS = 1000
DEFAULT_MERGE_GAP_MS = 500

_ROUND_DIGITS = 4

SOURCE_AROUSAL = "arousal"
SOURCE_VOLUME = "volume"


def detect_highlights(
    emotion_path: Path,
    out_dir: Path,
    *,
    threshold_z: float = DEFAULT_THRESHOLD_Z,
    volume_threshold_z: float = DEFAULT_VOLUME_THRESHOLD_Z,
    min_duration_ms: int = DEFAULT_MIN_DURATION_MS,
    merge_gap_ms: int = DEFAULT_MERGE_GAP_MS,
) -> dict[str, str]:
    """Read emotion.json, compute highlights, write highlights.json, return artifacts dict."""
    data = json.loads(emotion_path.read_text(encoding="utf-8"))
    segments = data.get("segments", [])

    result = compute_highlights(
        segments,
        threshold_z=threshold_z,
        volume_threshold_z=volume_threshold_z,
        min_duration_ms=min_duration_ms,
        merge_gap_ms=merge_gap_ms,
    )

    out_path = out_dir / "highlights.json"
    out_path.write_text(
        json.dumps(result.to_dict(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    arousal_count = sum(1 for h in result.highlights if h.source == SOURCE_AROUSAL)
    volume_count = sum(1 for h in result.highlights if h.source == SOURCE_VOLUME)
    logger.info(
        "highlights detected: total=%d arousal=%d volume=%d "
        "threshold_z=%.2f volume_threshold_z=%.2f segments=%d",
        len(result.highlights),
        arousal_count,
        volume_count,
        threshold_z,
        volume_threshold_z,
        result.stats["segment_count"],
    )
    return {"highlights": str(out_path)}


def compute_highlights(
    segments: list[dict[str, Any]],
    *,
    threshold_z: float,
    volume_threshold_z: float,
    min_duration_ms: int,
    merge_gap_ms: int,
) -> HighlightResult:
    """Pure function: from emotion segments compute a HighlightResult."""
    parameters: dict[str, Any] = {
        "threshold_z": threshold_z,
        "volume_threshold_z": volume_threshold_z,
        "min_duration_ms": min_duration_ms,
        "merge_gap_ms": merge_gap_ms,
    }

    if not segments:
        return HighlightResult(
            algorithm=ALGORITHM_NAME,
            parameters=parameters,
            stats={
                "arousal_mean": 0.0,
                "arousal_std": 0.0,
                "rms_mean": 0.0,
                "rms_std": 0.0,
                "segment_count": 0,
            },
            highlights=[],
        )

    arousals = [float(s["emotion"]["arousal"]) for s in segments]
    rms_values = [float(s.get("rms", 0.0)) for s in segments]

    arousal_mean, arousal_std = _mean_std(arousals)
    rms_mean, rms_std = _mean_std(rms_values)

    stats: dict[str, Any] = {
        "arousal_mean": round(arousal_mean, _ROUND_DIGITS),
        "arousal_std": round(arousal_std, _ROUND_DIGITS),
        "rms_mean": round(rms_mean, _ROUND_DIGITS),
        "rms_std": round(rms_std, _ROUND_DIGITS),
        "segment_count": len(segments),
    }

    arousal_highlights = _detect_source_highlights(
        segments=segments,
        metric_values=arousals,
        mean=arousal_mean,
        std=arousal_std,
        threshold_z=threshold_z,
        min_duration_ms=min_duration_ms,
        merge_gap_ms=merge_gap_ms,
        source=SOURCE_AROUSAL,
    )
    volume_highlights = _detect_source_highlights(
        segments=segments,
        metric_values=rms_values,
        mean=rms_mean,
        std=rms_std,
        threshold_z=volume_threshold_z,
        min_duration_ms=min_duration_ms,
        merge_gap_ms=merge_gap_ms,
        source=SOURCE_VOLUME,
    )

    all_highlights = arousal_highlights + volume_highlights
    all_highlights.sort(key=lambda h: (h.start_ms, h.source))

    return HighlightResult(
        algorithm=ALGORITHM_NAME,
        parameters=parameters,
        stats=stats,
        highlights=all_highlights,
    )


def _mean_std(values: list[float]) -> tuple[float, float]:
    n = len(values)
    if n == 0:
        return 0.0, 0.0
    mean = sum(values) / n
    variance = sum((v - mean) ** 2 for v in values) / n
    return mean, math.sqrt(variance)


def _detect_source_highlights(
    *,
    segments: list[dict[str, Any]],
    metric_values: list[float],
    mean: float,
    std: float,
    threshold_z: float,
    min_duration_ms: int,
    merge_gap_ms: int,
    source: str,
) -> list[Highlight]:
    """Z-score based highlight detection for a single metric (arousal or rms)."""
    if std == 0:
        return []

    candidates: list[dict[str, Any]] = []
    for seg, value in zip(segments, metric_values, strict=True):
        z = (value - mean) / std
        if z >= threshold_z:
            candidates.append(
                {
                    "start_ms": int(seg["start_ms"]),
                    "end_ms": int(seg["end_ms"]),
                    "metric": value,
                    "z_score": z,
                }
            )

    if not candidates:
        return []

    candidates.sort(key=lambda c: c["start_ms"])
    merged: list[list[dict[str, Any]]] = [[candidates[0]]]
    for c in candidates[1:]:
        last_end = merged[-1][-1]["end_ms"]
        if c["start_ms"] - last_end <= merge_gap_ms:
            merged[-1].append(c)
        else:
            merged.append([c])

    highlights: list[Highlight] = []
    for group in merged:
        start_ms = group[0]["start_ms"]
        end_ms = group[-1]["end_ms"]
        if end_ms - start_ms < min_duration_ms:
            continue
        metrics_in_group = [c["metric"] for c in group]
        z_scores_in_group = [c["z_score"] for c in group]
        highlights.append(
            Highlight(
                start_ms=start_ms,
                end_ms=end_ms,
                source=source,
                metric_max=round(max(metrics_in_group), _ROUND_DIGITS),
                metric_mean=round(
                    sum(metrics_in_group) / len(metrics_in_group),
                    _ROUND_DIGITS,
                ),
                z_score_max=round(max(z_scores_in_group), _ROUND_DIGITS),
                segment_count=len(group),
            )
        )

    return highlights
