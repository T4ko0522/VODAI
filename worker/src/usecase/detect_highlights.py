"""Detect highlight regions from emotion.json using arousal z-score."""

from __future__ import annotations

import json
import logging
import math
from pathlib import Path
from typing import Any

from src.domain.highlights import Highlight, HighlightResult

logger = logging.getLogger(__name__)

ALGORITHM_NAME = "arousal_zscore"
DEFAULT_THRESHOLD_Z = 1.0
DEFAULT_MIN_DURATION_MS = 1000
DEFAULT_MERGE_GAP_MS = 500

_ROUND_DIGITS = 4


def detect_highlights(
    emotion_path: Path,
    out_dir: Path,
    *,
    threshold_z: float = DEFAULT_THRESHOLD_Z,
    min_duration_ms: int = DEFAULT_MIN_DURATION_MS,
    merge_gap_ms: int = DEFAULT_MERGE_GAP_MS,
) -> dict[str, str]:
    """Read emotion.json, compute highlights, write highlights.json, return artifacts dict."""
    data = json.loads(emotion_path.read_text(encoding="utf-8"))
    segments = data.get("segments", [])

    result = compute_highlights(
        segments,
        threshold_z=threshold_z,
        min_duration_ms=min_duration_ms,
        merge_gap_ms=merge_gap_ms,
    )

    out_path = out_dir / "highlights.json"
    out_path.write_text(
        json.dumps(result.to_dict(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    logger.info(
        "highlights detected: count=%d threshold_z=%.2f segments=%d",
        len(result.highlights),
        threshold_z,
        result.stats["segment_count"],
    )
    return {"highlights": str(out_path)}


def compute_highlights(
    segments: list[dict[str, Any]],
    *,
    threshold_z: float,
    min_duration_ms: int,
    merge_gap_ms: int,
) -> HighlightResult:
    """Pure function: from emotion segments compute a HighlightResult."""
    parameters: dict[str, Any] = {
        "threshold_z": threshold_z,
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
                "segment_count": 0,
            },
            highlights=[],
        )

    arousals = [float(s["emotion"]["arousal"]) for s in segments]
    n = len(arousals)
    mean = sum(arousals) / n
    variance = sum((a - mean) ** 2 for a in arousals) / n
    std = math.sqrt(variance)

    stats: dict[str, Any] = {
        "arousal_mean": round(mean, _ROUND_DIGITS),
        "arousal_std": round(std, _ROUND_DIGITS),
        "segment_count": n,
    }

    if std == 0:
        return HighlightResult(
            algorithm=ALGORITHM_NAME,
            parameters=parameters,
            stats=stats,
            highlights=[],
        )

    candidates: list[dict[str, Any]] = []
    for seg, arousal in zip(segments, arousals, strict=True):
        z = (arousal - mean) / std
        if z >= threshold_z:
            candidates.append(
                {
                    "start_ms": int(seg["start_ms"]),
                    "end_ms": int(seg["end_ms"]),
                    "arousal": arousal,
                    "z_score": z,
                }
            )

    if not candidates:
        return HighlightResult(
            algorithm=ALGORITHM_NAME,
            parameters=parameters,
            stats=stats,
            highlights=[],
        )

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
        arousals_in_group = [c["arousal"] for c in group]
        z_scores_in_group = [c["z_score"] for c in group]
        highlights.append(
            Highlight(
                start_ms=start_ms,
                end_ms=end_ms,
                arousal_max=round(max(arousals_in_group), _ROUND_DIGITS),
                arousal_mean=round(
                    sum(arousals_in_group) / len(arousals_in_group),
                    _ROUND_DIGITS,
                ),
                z_score_max=round(max(z_scores_in_group), _ROUND_DIGITS),
                segment_count=len(group),
            )
        )

    return HighlightResult(
        algorithm=ALGORITHM_NAME,
        parameters=parameters,
        stats=stats,
        highlights=highlights,
    )
