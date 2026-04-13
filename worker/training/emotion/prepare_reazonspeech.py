"""Download and prepare ReazonSpeech dataset for emotion domain adaptation.

Downloads reazon-research/reazonspeech from HuggingFace,
converts audio to 16kHz mono WAV, and generates pseudo AVD labels
using the base emotion model.

This is a gated dataset - requires HF_TOKEN env var or `huggingface-cli login`.

Usage:
    cd worker/
    uv run python -m training.emotion.prepare_reazonspeech \
        --output ./data/reazonspeech \
        --config small \
        --max-samples 5000 \
        --device cpu
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path
from typing import cast

import numpy as np
import soundfile as sf  # ty: ignore[unresolved-import]

_SAMPLING_RATE = 16000
_MIN_DURATION_SAMPLES = _SAMPLING_RATE  # 1 second minimum
_MAX_DURATION_SAMPLES = _SAMPLING_RATE * 15  # 15 seconds maximum


def _predict_avd_batch(
    audio_paths: list[Path],
    model_name: str,
    device: str,
) -> list[tuple[float, float, float]]:
    """Run base emotion model on audio files to generate pseudo AVD labels."""
    import torch
    from transformers import Wav2Vec2Processor

    from src.infra.emotion_model import _EmotionModel

    processor = Wav2Vec2Processor.from_pretrained(model_name)
    loaded = _EmotionModel.from_pretrained(model_name)
    model = cast(_EmotionModel, loaded.to(device))  # ty: ignore[invalid-argument-type]
    model.eval()

    results: list[tuple[float, float, float]] = []

    for path in audio_paths:
        import wave

        with wave.open(str(path), "rb") as wf:
            frames = wf.readframes(wf.getnframes())
        signal = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0

        inputs = processor(signal, sampling_rate=_SAMPLING_RATE)
        input_values = np.array(inputs["input_values"][0], dtype=np.float32).reshape(1, -1)
        tensor = torch.from_numpy(input_values).to(device)

        with torch.no_grad():
            logits = model(tensor)[1]

        values = logits.detach().cpu().numpy()[0]
        results.append((
            float(np.clip(values[0], 0.0, 1.0)),
            float(np.clip(values[1], 0.0, 1.0)),
            float(np.clip(values[2], 0.0, 1.0)),
        ))

    return results


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Prepare ReazonSpeech for emotion domain adaptation",
    )
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument(
        "--config",
        default="small",
        choices=["tiny", "small", "medium", "large", "all"],
        help="Dataset size config (default: small = 100h)",
    )
    parser.add_argument(
        "--max-samples", type=int, default=5000, help="Max samples to process",
    )
    parser.add_argument(
        "--device", default="cpu", choices=["cpu", "cuda"],
    )
    parser.add_argument(
        "--base-model",
        default="audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
        help="Base emotion model for pseudo-labeling",
    )
    parser.add_argument(
        "--skip-pseudo-label", action="store_true", help="Audio only, no labels",
    )
    args = parser.parse_args()

    try:
        import requests
        from datasets import load_dataset  # ty: ignore[unresolved-import]
    except ImportError:
        print(
            "ERROR: 'datasets' and 'requests' required. "
            "Install: pip install datasets requests",
            file=sys.stderr,
        )
        sys.exit(1)

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    print(f"Downloading ReazonSpeech ({args.config}) from HuggingFace...")
    print("  (This is a gated dataset - HF_TOKEN or huggingface-cli login required)")

    hf_token = os.environ.get("HF_TOKEN", "")
    headers = {"Authorization": f"Bearer {hf_token}"} if hf_token else {}

    # Dataset uses a custom loading script (no longer supported by datasets lib).
    # Use the Dataset Viewer Parquet API to get auto-converted parquet URLs.
    api_url = (
        "https://huggingface.co/api/datasets/"
        f"reazon-research/reazonspeech/parquet/{args.config}/train"
    )
    resp = requests.get(api_url, headers=headers, timeout=30)
    if resp.status_code != 200:
        print(
            f"ERROR: Failed to fetch parquet URLs (HTTP {resp.status_code}). "
            "Check HF_TOKEN and dataset access.",
            file=sys.stderr,
        )
        sys.exit(1)

    parquet_urls = resp.json()
    print(f"  Found {len(parquet_urls)} parquet files")

    ds = load_dataset(
        "parquet",
        data_files={"train": parquet_urls},
        split="train",
        streaming=True,
        storage_options={"headers": headers} if hf_token else None,
    )

    # Phase 1: Download and convert audio
    print(f"Processing up to {args.max_samples} samples...")
    written_paths: list[Path] = []
    skipped = 0

    for i, sample in enumerate(ds):
        if i >= args.max_samples:
            break

        audio_data = sample.get("audio")
        if audio_data is None:
            skipped += 1
            continue

        try:
            signal = np.array(audio_data["array"], dtype=np.float32)
            sr = audio_data["sampling_rate"]
        except (KeyError, TypeError):
            skipped += 1
            continue

        # Convert to mono if stereo
        if signal.ndim > 1:
            signal = signal.mean(axis=1)

        # Resample to 16kHz if needed
        if sr != _SAMPLING_RATE:
            try:
                import librosa  # ty: ignore[unresolved-import]

                signal = librosa.resample(signal, orig_sr=sr, target_sr=_SAMPLING_RATE)
            except ImportError:
                ratio = _SAMPLING_RATE / sr
                new_len = int(len(signal) * ratio)
                indices = np.linspace(0, len(signal) - 1, new_len).astype(int)
                signal = signal[indices]

        # Skip too short or too long
        if len(signal) < _MIN_DURATION_SAMPLES:
            skipped += 1
            continue
        if len(signal) > _MAX_DURATION_SAMPLES:
            signal = signal[:_MAX_DURATION_SAMPLES]

        filename = f"reazonspeech_{i:06d}.wav"
        wav_path = audio_dir / filename
        sf.write(str(wav_path), signal, _SAMPLING_RATE, subtype="PCM_16")
        written_paths.append(wav_path)

        if (i + 1) % 500 == 0:
            print(f"  {i + 1} processed, {len(written_paths)} saved, {skipped} skipped...")

    print(f"Audio conversion done: {len(written_paths)} saved, {skipped} skipped.")

    if not written_paths:
        print("ERROR: No samples saved. Check HF_TOKEN and dataset access.", file=sys.stderr)
        sys.exit(1)

    # Phase 2: Pseudo-labeling with base emotion model
    labels_path = out_dir / "labels.csv"

    if args.skip_pseudo_label:
        print("Skipping pseudo-labeling (--skip-pseudo-label). Writing paths only.")
        with open(labels_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["path", "arousal", "dominance", "valence"])
            for wav_path in written_paths:
                rel = wav_path.relative_to(out_dir)
                writer.writerow([str(rel), "", "", ""])
    else:
        print(f"Generating pseudo AVD labels with {args.base_model} on {args.device}...")
        batch_size = 100
        all_avd: list[tuple[float, float, float]] = []

        for batch_start in range(0, len(written_paths), batch_size):
            batch = written_paths[batch_start : batch_start + batch_size]
            avd_batch = _predict_avd_batch(batch, args.base_model, args.device)
            all_avd.extend(avd_batch)

            done = min(batch_start + batch_size, len(written_paths))
            print(f"  {done}/{len(written_paths)} labeled...")

        with open(labels_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["path", "arousal", "dominance", "valence"])
            for wav_path, (a, d, v) in zip(written_paths, all_avd):
                rel = wav_path.relative_to(out_dir)
                writer.writerow([str(rel), f"{a:.4f}", f"{d:.4f}", f"{v:.4f}"])

        print("Pseudo-labeling done.")

    print(f"Complete: {len(written_paths)} samples")
    print(f"  Audio: {audio_dir}")
    print(f"  Labels: {labels_path}")


if __name__ == "__main__":
    main()
