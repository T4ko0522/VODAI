"""Compare emotion detection between base model and fine-tuned model."""

from __future__ import annotations

import sys
import time
from pathlib import Path

import librosa
import numpy as np

# Add worker root to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.infra.emotion_model import EmotionPredictor

_SAMPLING_RATE = 16000
_CHUNK_SEC = 5

_BASE_MODEL = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim"
_FT_MODEL = str(Path(__file__).resolve().parent.parent / "emotion-ja" / "best")


def load_audio(path: str) -> np.ndarray:
    signal, _ = librosa.load(path, sr=_SAMPLING_RATE, mono=True)
    return signal.astype(np.float32)


def chunk_audio(signal: np.ndarray, chunk_sec: int = _CHUNK_SEC) -> list[tuple[int, int, np.ndarray]]:
    chunk_samples = chunk_sec * _SAMPLING_RATE
    chunks: list[tuple[int, int, np.ndarray]] = []
    for i in range(0, len(signal), chunk_samples):
        end = min(i + chunk_samples, len(signal))
        if end - i < _SAMPLING_RATE:
            break
        start_ms = int(i / _SAMPLING_RATE * 1000)
        end_ms = int(end / _SAMPLING_RATE * 1000)
        chunks.append((start_ms, end_ms, signal[i:end]))
    return chunks


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python scripts/compare_emotion.py <audio_file>")
        sys.exit(1)

    audio_path = sys.argv[1]
    print(f"Audio: {audio_path}")
    print(f"Base model: {_BASE_MODEL}")
    print(f"FT model:   {_FT_MODEL}\n")

    print("Loading audio...")
    signal = load_audio(audio_path)
    duration_sec = len(signal) / _SAMPLING_RATE
    print(f"Duration: {duration_sec:.1f}s / Chunks: {_CHUNK_SEC}s each\n")

    chunks = chunk_audio(signal)

    print("Loading base model...")
    t0 = time.perf_counter()
    base = EmotionPredictor(model_name=_BASE_MODEL, device="cpu")
    print(f"  -> {time.perf_counter() - t0:.1f}s\n")

    print("Loading FT model...")
    t0 = time.perf_counter()
    ft = EmotionPredictor(model_name=_FT_MODEL, device="cpu")
    print(f"  -> {time.perf_counter() - t0:.1f}s\n")

    header = f"{'Time':>12}  |  {'--- Base Model ---':^30}  |  {'--- FT Model (JA) ---':^30}  |  {'--- Delta ---':^30}"
    sub = f"{'':>12}  |  {'Arousal':>8} {'Dominance':>9} {'Valence':>9}  |  {'Arousal':>8} {'Dominance':>9} {'Valence':>9}  |  {'Arousal':>8} {'Dominance':>9} {'Valence':>9}"
    sep = "-" * len(header)

    print(sep)
    print(header)
    print(sub)
    print(sep)

    sum_base = np.zeros(3)
    sum_ft = np.zeros(3)

    for start_ms, end_ms, chunk in chunks:
        b = base.predict(chunk)
        f = ft.predict(chunk)

        base_vals = np.array([b.arousal, b.dominance, b.valence])
        ft_vals = np.array([f.arousal, f.dominance, f.valence])
        delta = ft_vals - base_vals

        sum_base += base_vals
        sum_ft += ft_vals

        time_label = f"{start_ms / 1000:.1f}-{end_ms / 1000:.1f}s"
        print(
            f"{time_label:>12}  |  "
            f"{b.arousal:8.4f} {b.dominance:9.4f} {b.valence:9.4f}  |  "
            f"{f.arousal:8.4f} {f.dominance:9.4f} {f.valence:9.4f}  |  "
            f"{delta[0]:+8.4f} {delta[1]:+9.4f} {delta[2]:+9.4f}"
        )

    print(sep)

    n = len(chunks)
    avg_base = sum_base / n
    avg_ft = sum_ft / n
    avg_delta = avg_ft - avg_base

    print(
        f"{'AVERAGE':>12}  |  "
        f"{avg_base[0]:8.4f} {avg_base[1]:9.4f} {avg_base[2]:9.4f}  |  "
        f"{avg_ft[0]:8.4f} {avg_ft[1]:9.4f} {avg_ft[2]:9.4f}  |  "
        f"{avg_delta[0]:+8.4f} {avg_delta[1]:+9.4f} {avg_delta[2]:+9.4f}"
    )
    print(sep)


if __name__ == "__main__":
    main()
