"""Highlight detection domain types."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class Highlight:
    """A contiguous region flagged as a highlight in the video timeline.

    source は検出根拠を表す:
      - "arousal": 感情の arousal z-score が閾値を超えた区間
      - "volume" : 音量 (RMS) の z-score が閾値を超えた区間
    metric_max / metric_mean は source に応じた値（arousal か rms）を格納する。
    """

    start_ms: int
    end_ms: int
    source: str
    metric_max: float
    metric_mean: float
    z_score_max: float
    segment_count: int


@dataclass(frozen=True)
class HighlightResult:
    """Complete highlight detection output serialised to highlights.json."""

    algorithm: str
    parameters: dict[str, Any]
    stats: dict[str, Any]
    highlights: list[Highlight]

    def to_dict(self) -> dict[str, Any]:
        return {
            "algorithm": self.algorithm,
            "parameters": self.parameters,
            "stats": self.stats,
            "highlights": [asdict(h) for h in self.highlights],
        }
