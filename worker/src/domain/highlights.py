"""Highlight detection domain types."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class Highlight:
    """A contiguous region of high arousal in the video timeline."""

    start_ms: int
    end_ms: int
    arousal_max: float
    arousal_mean: float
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
