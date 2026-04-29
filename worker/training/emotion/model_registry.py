"""Registry of FT emotion models and the audeering FT base.

This is the **only** place in the repository where individual FT model
versions are enumerated. Evaluation and visualisation scripts consume
``EMOTION_MODELS`` instead of carrying their own path tables, and the
production runtime looks up the current default via
``src.infra.emotion.constants.DEFAULT_EMOTION_MODEL`` (re-exported here as
``current_production_model``) so that promoting a new version requires
updating one constant.

Layering: ``training`` may depend on ``src``; the reverse is not allowed.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from src.infra.emotion.constants import DEFAULT_EMOTION_MODEL

ModelStatus = Literal["production", "experimental", "archived", "external"]


@dataclass(frozen=True)
class EmotionModelEntry:
    """A single emotion model artifact.

    ``name_or_path`` is whatever ``Wav2Vec2Processor.from_pretrained`` and
    ``EmotionRegressionModel.from_pretrained`` accept — Hugging Face Hub
    repo id (e.g. ``audeering/wav2vec2-...``) or a local relative path
    rooted at the worker process cwd (e.g. ``models/emotion-ja-v5``).
    """

    label: str
    name_or_path: str
    status: ModelStatus
    notes: str = ""


BASE_FT_MODEL = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim"
"""FT base model used by stage 1 / stage 2 fine-tuning scripts."""


EMOTION_MODELS: tuple[EmotionModelEntry, ...] = (
    EmotionModelEntry(
        label="audeering-base",
        name_or_path=BASE_FT_MODEL,
        status="external",
        notes="Foundation model used by stage 1 / stage 2 FT scripts.",
    ),
    EmotionModelEntry(
        label="v1",
        name_or_path="emotion-ja/best",
        status="archived",
        notes="Initial FT prototype.",
    ),
    EmotionModelEntry(
        label="v2",
        name_or_path="emotion-ja-v2/best",
        status="archived",
        notes="Second FT iteration.",
    ),
    EmotionModelEntry(
        label="v3",
        name_or_path="models/emotion-ja-v3/best",
        status="archived",
        notes="Apparent CCC 0.811 contained speaker leakage; superseded by v4.",
    ),
    EmotionModelEntry(
        label="v4",
        name_or_path="models/emotion-ja-v4",
        status="archived",
        notes="Speaker-disjoint holdout — true unseen-speaker CCC 0.7561 (uemura holdout).",
    ),
    EmotionModelEntry(
        label="v5",
        name_or_path=DEFAULT_EMOTION_MODEL,
        status="production",
        notes="Current production default.",
    ),
)


def find_by_label(label: str) -> EmotionModelEntry | None:
    """Return the registry entry with the given ``label``, or ``None``."""
    for entry in EMOTION_MODELS:
        if entry.label == label:
            return entry
    return None


def get_path_map() -> dict[str, str]:
    """Return a ``label -> name_or_path`` mapping for evaluation scripts."""
    return {entry.label: entry.name_or_path for entry in EMOTION_MODELS}


def current_production_model() -> str:
    """Return the production default model identifier (== DEFAULT_EMOTION_MODEL)."""
    return DEFAULT_EMOTION_MODEL
