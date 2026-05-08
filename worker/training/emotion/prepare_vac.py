"""Download and prepare Voice Actress Corpus (VAC) for emotion fine-tuning.

Downloads tar.gz archives from GitHub (voice-statistics), extracts WAV files,
resamples to 16kHz mono, and creates labels.csv in categorical format.

Usage:
    cd worker/
    uv run --group training python -m training.emotion.prepare_vac \
        --output ./data/vac \
        --emotions angry neutral happy

Source: https://voice-statistics.github.io/
License: CC BY 4.0
"""

from __future__ import annotations

import argparse
import csv
import io
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

import numpy as np

_ACTRESSES = ["tsuchiya", "fujitou", "uemura"]
_EMOTIONS = ["angry", "happy", "normal"]
_BASE_URL = (
    "https://github.com/voice-statistics/voice-statistics.github.com"
    "/raw/master/assets/data"
)
_SAMPLING_RATE = 16000
_EMOTION_MAP = {"angry": "anger", "happy": "happy", "normal": "neutral"}


def _download(url: str) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "vodai-worker/1.0"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.read()
    except Exception as e:
        print(f"  SKIP {url}: {e}", file=sys.stderr)
        return None


def _resample(signal: np.ndarray, sr: int) -> np.ndarray | None:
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
        writer.writerow(["path", "emotion", "speaker"])

        for actress in _ACTRESSES:
            for emotion in args.emotions:
                label = _EMOTION_MAP[emotion]
                archive_name = f"{actress}_{emotion}.tar.gz"
                url = f"{_BASE_URL}/{archive_name}"
                print(f"Downloading {archive_name} ({label})...")

                raw = _download(url)
                if raw is None:
                    print(f"  FAILED: {archive_name}", file=sys.stderr)
                    continue

                with tempfile.TemporaryDirectory() as td:
                    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tar:
                        tar.extractall(td, filter="data")

                    wav_files = sorted(Path(td).rglob("*.wav"))
                    print(f"  extracted {len(wav_files)} files")

                    for wav_path in wav_files:
                        try:
                            signal, sr = sf.read(str(wav_path))
                        except Exception as e:
                            print(f"  SKIP {wav_path.name}: {e}", file=sys.stderr)
                            skipped += 1
                            continue

                        resampled = _resample(signal, sr)
                        if resampled is None:
                            skipped += 1
                            continue

                        out_name = f"vac_{label}_{actress}_{wav_path.stem}.wav"
                        sf.write(
                            str(audio_dir / out_name),
                            resampled,
                            _SAMPLING_RATE,
                            subtype="PCM_16",
                        )
                        writer.writerow([f"audio/{out_name}", label, actress])
                        written += 1

                print(f"  -> {written} written so far")

    print(f"\nDone. {written} samples, {skipped} skipped.")
    print(f"  {labels_path}")
    print(f"  {audio_dir}")


if __name__ == "__main__":
    main()
