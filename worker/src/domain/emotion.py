"""Emotion detection domain types."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any


@dataclass
class EmotionValue:
    """Dimensional emotion value (AVD model)."""

    arousal: float
    dominance: float
    valence: float


@dataclass
class EmotionSegment:
    """Emotion detection result for a single audio segment."""

    start_ms: int
    end_ms: int
    emotion: EmotionValue
    speaker_id: str | None = None


@dataclass
class EmotionResult:
    """Complete emotion detection output."""

    segments: list[EmotionSegment]
    model: str

    def to_dict(self) -> dict[str, Any]:
        """Serialize to emotion.json format."""
        return {
            "model": self.model,
            "segments": [asdict(s) for s in self.segments],
        }
