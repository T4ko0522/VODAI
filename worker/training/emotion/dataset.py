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

from training.emotion.avd_mapping import AVDTarget, map_category_to_avd

_SAMPLING_RATE = 16000


@dataclass
class EmotionSample:
    """A single training sample."""

    audio_path: Path
    target: AVDTarget


def load_dataset(dataset_dir: str | Path) -> list[EmotionSample]:
    """Load dataset from directory.

    Auto-detects label format (AVD continuous vs categorical).
    """
    root = Path(dataset_dir)
    labels_path = root / "labels.csv"
    if not labels_path.exists():
        raise FileNotFoundError(f"labels.csv not found in {root}")

    samples: list[EmotionSample] = []

    with open(labels_path, encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames or []

        is_avd_mode = "arousal" in fieldnames
        is_categorical_mode = "emotion" in fieldnames

        if not is_avd_mode and not is_categorical_mode:
            raise ValueError(
                "labels.csv must have columns: "
                "(path, arousal, dominance, valence) or (path, emotion)"
            )

        for row in reader:
            audio_path = root / row["path"]
            if not audio_path.exists():
                continue

            if is_avd_mode:
                target = AVDTarget(
                    arousal=float(row["arousal"]),
                    dominance=float(row["dominance"]),
                    valence=float(row["valence"]),
                )
            else:
                target = map_category_to_avd(row["emotion"])

            samples.append(EmotionSample(audio_path=audio_path, target=target))

    return samples


def load_wav_signal(audio_path: Path) -> np.ndarray:
    """Load 16kHz mono WAV as float32 numpy array."""
    with wave.open(str(audio_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
