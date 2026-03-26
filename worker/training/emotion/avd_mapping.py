"""Categorical emotion → AVD continuous value mapping.

Maps categorical emotion labels (e.g., from JTES dataset) to
Arousal/Dominance/Valence continuous values for regression training.

References:
- Russell's circumplex model of affect
- MSP-Podcast annotation guidelines (base model's training data)
"""

from __future__ import annotations

from dataclasses import dataclass

# --- Mapping table -----------------------------------------------------------
# Values are approximate centroids in AVD space [0, 1].
# Source: literature consensus + MSP-Podcast annotation guidelines.
#
# Adjust these values based on annotation guidelines of your target dataset.

_CATEGORY_TO_AVD: dict[str, tuple[float, float, float]] = {
    # label: (arousal, dominance, valence)
    "anger": (0.80, 0.70, 0.15),
    "disgust": (0.60, 0.55, 0.20),
    "fear": (0.75, 0.25, 0.15),
    "joy": (0.70, 0.55, 0.80),
    "happy": (0.70, 0.55, 0.80),
    "sadness": (0.30, 0.25, 0.15),
    "sad": (0.30, 0.25, 0.15),
    "surprise": (0.75, 0.50, 0.55),
    "neutral": (0.50, 0.50, 0.50),
    # Japanese aliases (JTES / OGVC)
    "怒り": (0.80, 0.70, 0.15),
    "嫌悪": (0.60, 0.55, 0.20),
    "恐怖": (0.75, 0.25, 0.15),
    "喜び": (0.70, 0.55, 0.80),
    "happiness": (0.70, 0.55, 0.80),
    "悲しみ": (0.30, 0.25, 0.15),
    "驚き": (0.75, 0.50, 0.55),
    "平静": (0.50, 0.50, 0.50),
}


@dataclass(frozen=True)
class AVDTarget:
    """Training target with AVD values."""

    arousal: float
    dominance: float
    valence: float


def map_category_to_avd(label: str) -> AVDTarget:
    """Convert categorical emotion label to AVD target values.

    Raises:
        KeyError: If label is not in the mapping table.
    """
    key = label.strip().lower()
    if key not in _CATEGORY_TO_AVD:
        raise KeyError(
            f"Unknown emotion label: '{label}'. Known labels: {sorted(_CATEGORY_TO_AVD.keys())}"
        )
    a, d, v = _CATEGORY_TO_AVD[key]
    return AVDTarget(arousal=a, dominance=d, valence=v)


def supported_labels() -> list[str]:
    """Return all supported emotion labels."""
    return sorted(_CATEGORY_TO_AVD.keys())
