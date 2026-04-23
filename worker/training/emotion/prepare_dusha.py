"""Download and prepare Dusha (Russian emotional speech) for Stage-1 pretrain.

Source: https://huggingface.co/datasets/KELONMYOSA/dusha_emotion_audio
License: Sber Golos (check the PDF linked from the dataset card)
Labels : categorical (neutral / positive / sad / angry / other)

Dusha only ships categorical labels; we map them to AVD using the shared
``avd_mapping`` table (``standard`` variant) so the output schema matches
the VAD-continuous Stage-1 datasets (Quechua-SER, ESCorpus-PE).

``other`` is dropped because the label is semantically ambiguous.

Streaming via the dataset-viewer parquet API keeps the download bounded
by ``--max-samples`` rather than pulling the full ~11 GB corpus.

Usage::

    uv run --group training python -m training.emotion.prepare_dusha \\
        --output ./data/dusha --max-samples 5000
"""

from __future__ import annotations

import argparse
import csv
import io
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf  # ty: ignore[unresolved-import]

# Local import via sys.path hack to mirror the other prepare_*.py scripts.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))
from training.emotion.avd_mapping import map_category_to_avd  # noqa: E402

_SAMPLING_RATE = 16000
_MIN_DURATION_SAMPLES = _SAMPLING_RATE  # 1 s minimum
_MAX_DURATION_SAMPLES = _SAMPLING_RATE * 15  # 15 s maximum

_DROP_LABELS = {"other"}
# Dusha ships raw Russian category strings; normalize common aliases.
_LABEL_ALIASES: dict[str, str] = {
    "positive": "happy",
    "angry": "anger",
    "neutral": "neutral",
    "sad": "sadness",
}


def _resample(signal: np.ndarray, sr: int) -> np.ndarray | None:
    if signal.ndim > 1:
        signal = signal.mean(axis=1)
    signal = signal.astype(np.float32)
    if sr != _SAMPLING_RATE:
        try:
            import librosa  # ty: ignore[unresolved-import]

            signal = librosa.resample(signal, orig_sr=sr, target_sr=_SAMPLING_RATE)
        except ImportError:
            ratio = _SAMPLING_RATE / sr
            new_len = int(len(signal) * ratio)
            indices = np.linspace(0, len(signal) - 1, new_len).astype(int)
            signal = signal[indices]
    if len(signal) < _MIN_DURATION_SAMPLES:
        return None
    if len(signal) > _MAX_DURATION_SAMPLES:
        signal = signal[:_MAX_DURATION_SAMPLES]
    return signal


def _extract_label(sample: dict) -> str | None:
    """Find a category label regardless of which column name Dusha exposes."""
    for key in ("label", "emotion", "style", "class"):
        value = sample.get(key)
        if value is None:
            continue
        if isinstance(value, (int, np.integer)):
            # ClassLabel feature: int → str mapping is unknown without the
            # feature spec, so fall back to numeric stringification.
            return str(int(value))
        return str(value).strip().lower()
    return None


def _extract_audio(sample: dict) -> tuple[np.ndarray, int] | None:
    """Read audio bytes or array from a streaming row."""
    audio = sample.get("audio")
    if audio is None:
        return None

    # HF streaming usually returns {"array": np.ndarray, "sampling_rate": int}.
    if isinstance(audio, dict):
        arr = audio.get("array")
        sr = audio.get("sampling_rate")
        if arr is not None and sr is not None:
            return np.asarray(arr, dtype=np.float32), int(sr)
        raw = audio.get("bytes")
        if raw is not None:
            signal, sr = sf.read(io.BytesIO(raw))
            return np.asarray(signal), int(sr)
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare Dusha for Stage-1 pretrain")
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument(
        "--max-samples",
        type=int,
        default=5000,
        help="Maximum samples to process (Dusha is ~300k total)",
    )
    parser.add_argument(
        "--split",
        default="train",
        choices=["train", "test"],
    )
    parser.add_argument(
        "--config",
        default="default",
        help="Parquet viewer config name (usually 'default')",
    )
    args = parser.parse_args()

    try:
        import requests  # ty: ignore[unresolved-import]
        from datasets import load_dataset  # ty: ignore[unresolved-import]
    except ImportError:
        print(
            "ERROR: 'datasets' and 'requests' required. Install with: "
            "pip install datasets requests",
            file=sys.stderr,
        )
        sys.exit(1)

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    labels_path = out_dir / "labels.csv"

    hf_token = os.environ.get("HF_TOKEN", "")
    headers = {"Authorization": f"Bearer {hf_token}"} if hf_token else {}

    api_url = (
        "https://huggingface.co/api/datasets/"
        f"KELONMYOSA/dusha_emotion_audio/parquet/{args.config}/{args.split}"
    )
    print(f"Fetching parquet URLs from {api_url}...")
    resp = requests.get(api_url, headers=headers, timeout=60)
    if resp.status_code != 200:
        print(
            f"ERROR: parquet viewer API returned {resp.status_code}. "
            "The dataset may require a different config name or HF login.",
            file=sys.stderr,
        )
        sys.exit(1)

    parquet_urls = resp.json()
    if not isinstance(parquet_urls, list) or not parquet_urls:
        print("ERROR: parquet viewer API returned no files", file=sys.stderr)
        sys.exit(1)
    print(f"  {len(parquet_urls)} parquet file(s) discovered")

    ds = load_dataset(
        "parquet",
        data_files={args.split: parquet_urls},
        split=args.split,
        streaming=True,
        storage_options={"headers": headers} if hf_token else None,
    )

    written = 0
    skipped = 0
    label_hist: dict[str, int] = {}

    with labels_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["path", "arousal", "dominance", "valence", "emotion"])

        for i, sample in enumerate(ds):
            if written >= args.max_samples:
                break

            raw_label = _extract_label(sample)
            if raw_label is None:
                skipped += 1
                continue
            if raw_label in _DROP_LABELS:
                skipped += 1
                continue

            alias = _LABEL_ALIASES.get(raw_label, raw_label)
            try:
                target = map_category_to_avd(alias, variant="standard")
            except KeyError:
                skipped += 1
                continue

            audio = _extract_audio(sample)
            if audio is None:
                skipped += 1
                continue
            signal, sr = audio

            resampled = _resample(signal, sr)
            if resampled is None:
                skipped += 1
                continue

            out_name = f"dusha_{args.split}_{i:06d}.wav"
            sf.write(
                str(audio_dir / out_name),
                resampled,
                _SAMPLING_RATE,
                subtype="PCM_16",
            )
            writer.writerow([
                f"audio/{out_name}",
                f"{target.arousal:.4f}",
                f"{target.dominance:.4f}",
                f"{target.valence:.4f}",
                alias,
            ])
            written += 1
            label_hist[alias] = label_hist.get(alias, 0) + 1
            if written % 500 == 0:
                print(f"  {written}/{args.max_samples} written (skipped={skipped})...")

    print(f"\nDone. {written} samples, {skipped} skipped.")
    print(f"  label distribution: {label_hist}")
    print(f"  {labels_path}")


if __name__ == "__main__":
    main()
