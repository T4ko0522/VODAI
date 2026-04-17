"""Download and prepare Voice Actress Corpus (VAC) for emotion fine-tuning.

Downloads WAV files from GitHub (voice-statistics), resamples to 16kHz mono,
and creates labels.csv in categorical format.

Usage:
    cd worker/
    uv run --group training python -m training.emotion.prepare_vac \
        --output ./data/vac \
        --emotions angry neutral happy

Source: https://github.com/voice-statistics/voice-statistics.github.io
License: CC BY 4.0
"""

from __future__ import annotations

import argparse
import csv
import io
import sys
import urllib.request
from pathlib import Path

import numpy as np

_ACTRESSES = ["tsuchiya", "fujitou", "uemura"]
_EMOTIONS = ["angry", "happy", "normal"]
_SAMPLES_PER_SET = 100
_BASE_URL = (
    "https://raw.githubusercontent.com/"
    "voice-statistics/voice-statistics.github.io/master/assets/data"
)
_SAMPLING_RATE = 16000
# VAC → avd_mapping label name
_EMOTION_MAP = {"angry": "anger", "happy": "happy", "normal": "neutral"}


def _download_wav(url: str) -> bytes | None:
    try:
        with urllib.request.urlopen(url, timeout=30) as resp:
            return resp.read()
    except Exception as e:
        print(f"  SKIP {url}: {e}", file=sys.stderr)
        return None


def _resample_wav(raw_bytes: bytes) -> np.ndarray | None:
    try:
        import soundfile as sf

        signal, sr = sf.read(io.BytesIO(raw_bytes))
    except Exception as e:
        print(f"  decode error: {e}", file=sys.stderr)
        return None

    if signal.ndim > 1:
        signal = signal.mean(axis=1)
    signal = signal.astype(np.float32)

    if sr != _SAMPLING_RATE:
        try:
            import librosa

            signal = librosa.resample(signal, orig_sr=sr, target_sr=_SAMPLING_RATE)
        except ImportError:
            ratio = _SAMPLING_RATE / sr
            new_len = int(len(signal) * ratio)
            indices = np.linspace(0, len(signal) - 1, new_len).astype(int)
            signal = signal[indices]

    if len(signal) < _SAMPLING_RATE:
        return None
    return signal


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare Voice Actress Corpus")
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument(
        "--emotions",
        nargs="+",
        default=["angry", "happy", "normal"],
        choices=_EMOTIONS,
        help="Emotions to download (default: all)",
    )
    args = parser.parse_args()

    import soundfile as sf

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    labels_path = out_dir / "labels.csv"

    written = 0
    skipped = 0

    with open(labels_path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["path", "emotion"])

        for actress in _ACTRESSES:
            for emotion in args.emotions:
                label = _EMOTION_MAP[emotion]
                print(f"Downloading {actress}/{emotion} ({label})...")

                for i in range(1, _SAMPLES_PER_SET + 1):
                    filename = f"{actress}_{emotion}_{i:03d}.wav"
                    url = f"{_BASE_URL}/{filename}"

                    raw = _download_wav(url)
                    if raw is None:
                        skipped += 1
                        continue

                    signal = _resample_wav(raw)
                    if signal is None:
                        skipped += 1
                        continue

                    out_name = f"vac_{label}_{actress}_{i:03d}.wav"
                    sf.write(str(audio_dir / out_name), signal, _SAMPLING_RATE, subtype="PCM_16")
                    writer.writerow([f"audio/{out_name}", label])
                    written += 1

                print(f"  -> {written} written so far")

    print(f"\nDone. {written} samples, {skipped} skipped.")
    print(f"  {labels_path}")
    print(f"  {audio_dir}")


if __name__ == "__main__":
    main()
