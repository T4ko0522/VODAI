"""Emotion detection domain types."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class EmotionValue:
    """Dimensional emotion value (AVD model)."""

    arousal: float
    dominance: float
    valence: float


@dataclass(frozen=True)
class EmotionSegment:
    """Emotion detection result for a single audio segment.

    rms は 16bit PCM を [-1.0, 1.0] に正規化した後の RMS。
    盛り上がり検出で「音量 z-score」を算出するために保持する。
    """

    start_ms: int
    end_ms: int
    emotion: EmotionValue
    rms: float
    speaker_id: str | None = None


@dataclass(frozen=True)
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
