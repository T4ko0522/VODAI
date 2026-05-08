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
        "--archive-cache",
        default=None,
        help="Reuse an already-downloaded tar.gz",
    )
    args = parser.parse_args()

    try:
        import shutil
        import tarfile
        import urllib.request

        import pandas as pd  # ty: ignore[unresolved-import]
    except ImportError as e:
        print(f"ERROR: required module missing: {e}", file=sys.stderr)
        sys.exit(1)

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    labels_path = out_dir / "labels.csv"

    hf_token = os.environ.get("HF_TOKEN", "")

    # Dusha's repo ships data/train.tar.gz + data/train.csv (classic layout,
    # no parquet viewer config). Fetch them directly via resolve/main.
    base = (
        "https://huggingface.co/datasets/"
        "KELONMYOSA/dusha_emotion_audio/resolve/main/data"
    )
    tar_url = f"{base}/{args.split}.tar.gz"
    csv_url = f"{base}/{args.split}.csv"

    work = out_dir / "_work"
    work.mkdir(parents=True, exist_ok=True)
    tar_path = Path(args.archive_cache) if args.archive_cache else work / f"{args.split}.tar.gz"
    csv_path = work / f"{args.split}.csv"

    def _download(url: str, dst: Path) -> None:
        req = urllib.request.Request(url)
        if hf_token:
            req.add_header("Authorization", f"Bearer {hf_token}")
        with urllib.request.urlopen(req, timeout=900) as r, dst.open("wb") as f:
            shutil.copyfileobj(r, f)

    if not tar_path.exists():
        print(f"Downloading {tar_url}...")
        _download(tar_url, tar_path)
        print(f"  saved to {tar_path} ({tar_path.stat().st_size / 1e9:.2f} GB)")

    if not csv_path.exists():
        print(f"Downloading {csv_url}...")
        _download(csv_url, csv_path)
        print(f"  saved to {csv_path}")

    print("Extracting tar.gz (this may take a while)...")
    extract_root = work / f"{args.split}_extracted"
    extract_root.mkdir(parents=True, exist_ok=True)
    with tarfile.open(tar_path) as tar:
        tar.extractall(extract_root, filter="data")

    print("Reading labels CSV...")
    df = pd.read_csv(csv_path)
    print(f"  columns: {list(df.columns)} / rows: {len(df)}")

    # Locate path + label columns robustly.
    path_col = None
    for c in ("audio_path", "path", "file", "filename", "file_name", "wav", "audio"):
        if c in df.columns:
            path_col = c
            break
    label_col = None
    for c in ("label", "emotion", "style", "class"):
        if c in df.columns:
            label_col = c
            break
    if path_col is None or label_col is None:
        print(
            f"ERROR: could not identify path/label columns in {list(df.columns)}",
            file=sys.stderr,
        )
        sys.exit(1)
    print(f"  using path_col={path_col!r} label_col={label_col!r}")

    written = 0
    skipped = 0
    label_hist: dict[str, int] = {}

    with labels_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["path", "arousal", "dominance", "valence", "emotion"])

        for idx, row in df.iterrows():
            if written >= args.max_samples:
                break

            raw_label = str(row[label_col]).strip().lower()
            if raw_label in _DROP_LABELS:
                skipped += 1
                continue

            alias = _LABEL_ALIASES.get(raw_label, raw_label)
            try:
                target = map_category_to_avd(alias, variant="standard")
            except KeyError:
                skipped += 1
                continue

            # Locate the extracted wav: the CSV stores something like
            # "crowd/<hash>.wav" relative to the tar root. Fall back to a
            # recursive search by stem if the exact relative path is missing.
            rel = str(row[path_col]).strip()
            src_audio = extract_root / rel
            if not src_audio.exists():
                matches = list(extract_root.rglob(Path(rel).name))
                if not matches:
                    skipped += 1
                    continue
                src_audio = matches[0]

            try:
                signal, sr = sf.read(str(src_audio))
            except Exception:
                skipped += 1
                continue

            resampled = _resample(np.asarray(signal), int(sr))
            if resampled is None:
                skipped += 1
                continue

            out_name = f"dusha_{args.split}_{idx:06d}.wav"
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
