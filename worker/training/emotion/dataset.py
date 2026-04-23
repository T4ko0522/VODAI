"""Dataset loading and preparation for emotion model fine-tuning.

Expected dataset directory structure:

    dataset_dir/
    ├── audio/
    │   ├── sample001.wav
    │   ├── sample002.wav
    │   └── ...
    └── labels.csv

labels.csv format (2 modes):

  Mode A - AVD continuous values (preferred):
    path,arousal,dominance,valence
    audio/sample001.wav,0.8,0.7,0.15
    audio/sample002.wav,0.3,0.25,0.15

  Mode B - Categorical labels (auto-mapped to AVD via avd_mapping):
    path,emotion
    audio/sample001.wav,anger
    audio/sample002.wav,sadness
"""

from __future__ import annotations

import csv
import wave
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from training.emotion.avd_mapping import AVDTarget, MappingVariant, map_category_to_avd

_SAMPLING_RATE = 16000


@dataclass
class EmotionSample:
    """A single training sample."""

    audio_path: Path
    target: AVDTarget


def load_dataset(
    dataset_dir: str | Path,
    variant: MappingVariant = "standard",
) -> list[EmotionSample]:
    """Load dataset from directory.

    Auto-detects label format (AVD continuous vs categorical).

    Args:
        dataset_dir: Directory containing labels.csv and audio/.
        variant: Category → AVD mapping variant. Use "japanese" for
            JVNV / VAC (Stage 2) so valence reflects Japanese expression,
            "standard" for multilingual Stage 1 data. Ignored when the
            CSV already contains continuous AVD columns.
    """
    root = Path(dataset_dir)
    labels_path = root / "labels.csv"
    if not labels_path.exists():
        raise FileNotFoundError(f"labels.csv not found in {root}")

    samples: list[EmotionSample] = []

    with open(labels_path, encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames or []

        has_avd_cols = {"arousal", "dominance", "valence"}.issubset(fieldnames)
        has_emotion_col = "emotion" in fieldnames

        if not has_avd_cols and not has_emotion_col:
            raise ValueError(
                "labels.csv must have columns: "
                "(path, arousal, dominance, valence) or (path, emotion)"
            )

        for row in reader:
            audio_path = root / row["path"]
            if not audio_path.exists():
                continue

            # Per-row mode: merged CSVs may mix AVD-continuous and
            # categorical rows. Prefer AVD values when all three are
            # present and non-empty, fall back to the emotion column.
            arousal = row.get("arousal", "").strip() if has_avd_cols else ""
            dominance = row.get("dominance", "").strip() if has_avd_cols else ""
            valence = row.get("valence", "").strip() if has_avd_cols else ""

            if arousal and dominance and valence:
                target = AVDTarget(
                    arousal=float(arousal),
                    dominance=float(dominance),
                    valence=float(valence),
                )
            elif has_emotion_col and row.get("emotion", "").strip():
                target = map_category_to_avd(row["emotion"], variant=variant)
            else:
                continue

            samples.append(EmotionSample(audio_path=audio_path, target=target))

    return samples


def load_wav_signal(audio_path: Path) -> np.ndarray:
    """Load 16kHz mono WAV as float32 numpy array."""
    with wave.open(str(audio_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
