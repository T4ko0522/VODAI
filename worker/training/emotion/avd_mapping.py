"""Categorical emotion → AVD continuous value mapping.

Maps categorical emotion labels (e.g., from JVNV dataset) to
Arousal/Dominance/Valence continuous values for regression training.

Two variants are provided:
  - "standard": English / MSP-Podcast-aligned consensus values.
  - "japanese": valence compressed toward neutral to reflect the more
    suppressed expression typical of Japanese speakers (本音と建前・敬語).

Stage-1 multilingual pretrain should use "standard". Stage-2 Japanese FT
(JVNV / VAC) should use "japanese" so that the supervision matches how
Japanese valence surfaces acoustically.

References:
- Russell's circumplex model of affect
- MSP-Podcast annotation guidelines (base model's training data)
- Pell et al. (2009): cross-cultural prosody of emotion
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

MappingVariant = Literal["standard", "japanese"]

# --- Standard mapping (English / MSP-Podcast aligned) -----------------------
# Values are approximate centroids in AVD space [0, 1].
_CATEGORY_TO_AVD_STANDARD: dict[str, tuple[float, float, float]] = {
    # label: (arousal, dominance, valence)
    "anger": (0.80, 0.70, 0.15),
    "disgust": (0.60, 0.55, 0.20),
    "fear": (0.75, 0.25, 0.15),
    "joy": (0.70, 0.55, 0.80),
    "happy": (0.70, 0.55, 0.80),
    "happiness": (0.70, 0.55, 0.80),
    "sadness": (0.30, 0.25, 0.15),
    "sad": (0.30, 0.25, 0.15),
    "surprise": (0.75, 0.50, 0.55),
    "neutral": (0.50, 0.50, 0.50),
    # Japanese aliases (JTES / OGVC)
    "怒り": (0.80, 0.70, 0.15),
    "嫌悪": (0.60, 0.55, 0.20),
    "恐怖": (0.75, 0.25, 0.15),
    "喜び": (0.70, 0.55, 0.80),
    "悲しみ": (0.30, 0.25, 0.15),
    "驚き": (0.75, 0.50, 0.55),
    "平静": (0.50, 0.50, 0.50),
}

# --- Japanese variant: valence compressed 30% toward 0.5 --------------------
# v_ja = 0.5 + (v_std - 0.5) * 0.7
#   anger  valence 0.15 → 0.255
#   joy    valence 0.80 → 0.710
#   sad    valence 0.15 → 0.255
# Arousal / dominance left unchanged (less culturally variable per Pell 2009).
_VALENCE_COMPRESSION = 0.7
_CATEGORY_TO_AVD_JAPANESE: dict[str, tuple[float, float, float]] = {
    label: (a, d, round(0.5 + (v - 0.5) * _VALENCE_COMPRESSION, 4))
    for label, (a, d, v) in _CATEGORY_TO_AVD_STANDARD.items()
}

_TABLES: dict[MappingVariant, dict[str, tuple[float, float, float]]] = {
    "standard": _CATEGORY_TO_AVD_STANDARD,
    "japanese": _CATEGORY_TO_AVD_JAPANESE,
}


@dataclass(frozen=True)
class AVDTarget:
    """Training target with AVD values."""

    arousal: float
    dominance: float
    valence: float


def map_category_to_avd(
    label: str,
    variant: MappingVariant = "standard",
) -> AVDTarget:
    """Convert a categorical emotion label to AVD target values.

    Args:
        label: Emotion category (e.g. "anger", "喜び").
        variant: "standard" (default, English-aligned) or
                 "japanese" (valence-compressed for Japanese data).

    Raises:
        KeyError: If the label is not in the mapping table.
    """
    key = label.strip().lower()
    table = _TABLES[variant]
    if key not in table:
        raise KeyError(
            f"Unknown emotion label: '{label}' (variant={variant}). "
            f"Known labels: {sorted(table.keys())}"
        )
    a, d, v = table[key]
    return AVDTarget(arousal=a, dominance=d, valence=v)


def supported_labels(variant: MappingVariant = "standard") -> list[str]:
    """Return all supported emotion labels for the given variant."""
    return sorted(_TABLES[variant].keys())
