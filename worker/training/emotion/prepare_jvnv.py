"""Download and prepare JVNV dataset for emotion fine-tuning.

Downloads asahi417/jvnv-emotional-speech-corpus from HuggingFace,
converts audio to 16kHz mono WAV, and creates labels.csv.

Bypasses torchcodec issue on Windows by reading parquet directly.

Usage:
    cd worker/
    uv run python -m training.emotion.prepare_jvnv --output ./data/jvnv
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


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare JVNV dataset")
    parser.add_argument("--output", required=True, help="Output directory")
    args = parser.parse_args()

    try:
        from datasets import load_dataset  # ty: ignore[unresolved-import]
    except ImportError:
        print("ERROR: 'datasets' required. Install: uv pip install datasets", file=sys.stderr)
        sys.exit(1)

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    print("Downloading JVNV dataset from HuggingFace...")

    hf_token = os.environ.get("HF_TOKEN") or None

    # Load without audio decoding to avoid torchcodec issue on Windows
    ds = load_dataset(
        "asahi417/jvnv-emotional-speech-corpus",
        split="test",
        token=hf_token,
    )
    # Remove audio feature to prevent decoding, work with raw arrow data
    ds_no_audio = ds.remove_columns(["audio"])

    # Get metadata first
    print(f"  {len(ds_no_audio)} samples")
    labels = set(ds_no_audio["style"])
    print(f"  Emotion labels: {sorted(labels)}")

    # Access raw parquet audio bytes via arrow table
    import pyarrow as pa  # ty: ignore[unresolved-import]

    table: pa.Table = ds.data
    audio_column = table.column("audio")

    labels_path = out_dir / "labels.csv"
    written = 0
    skipped = 0

    with open(labels_path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["path", "emotion", "speaker"])

        for i in range(len(ds_no_audio)):
            emotion = ds_no_audio[i]["style"]
            speaker = ds_no_audio[i]["speaker_id"]

            # Extract audio bytes from arrow struct
            audio_struct = audio_column[i].as_py()
            audio_bytes = audio_struct.get("bytes")
            if audio_bytes is None:
                # Might be a path reference
                skipped += 1
                continue

            try:
                signal, sr = sf.read(io.BytesIO(audio_bytes))
            except Exception as e:
                print(f"  SKIP {i}: {e}", file=sys.stderr)
                skipped += 1
                continue

            # Convert to mono if stereo
            if signal.ndim > 1:
                signal = signal.mean(axis=1)

            signal = signal.astype(np.float32)

            # Resample to 16kHz if needed
            if sr != 16000:
                try:
                    import librosa  # ty: ignore[unresolved-import]

                    signal = librosa.resample(signal, orig_sr=sr, target_sr=16000)
                except ImportError:
                    # Manual resample (simple decimation for 48k->16k)
                    ratio = 16000 / sr
                    new_len = int(len(signal) * ratio)
                    indices = np.linspace(0, len(signal) - 1, new_len).astype(int)
                    signal = signal[indices]

            if len(signal) < 16000:  # skip < 1 second
                skipped += 1
                continue

            filename = f"{emotion}_{speaker}_{i:04d}.wav"
            wav_path = audio_dir / filename
            sf.write(str(wav_path), signal, 16000, subtype="PCM_16")

            writer.writerow([f"audio/{filename}", emotion, speaker])
            written += 1

            if (i + 1) % 200 == 0:
                print(f"  {i + 1}/{len(ds_no_audio)} processed...")

    print(f"Done. {written} samples, {skipped} skipped.")
    print(f"  {labels_path}")
    print(f"  {audio_dir}")


if __name__ == "__main__":
    main()
