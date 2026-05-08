"""Download and prepare JSUT for emotion-domain Japanese pseudo-label pretrain.

Source: https://ss-takashi.sakura.ne.jp/corpus/jsut_ver1.1.zip
License: CC BY-SA 4.0 (no application required)
Speakers: 1 female (jsut_basic5000 etc.)

JSUT carries no emotion labels, so we run the base audeering emotion model
on each clip to generate pseudo AVD targets. Stage 1 can then see Japanese
prosody in addition to the multilingual real-label data (Quechua / Dusha).

Usage::

    uv run --group training python -m training.emotion.prepare_jsut \\
        --output ./data/jsut --max-samples 3000 --device cuda
"""

from __future__ import annotations

import argparse
import csv
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path
from typing import cast

import numpy as np
import soundfile as sf  # ty: ignore[unresolved-import]

_URL = "https://ss-takashi.sakura.ne.jp/corpus/jsut_ver1.1.zip"
_SAMPLING_RATE = 16000
_MIN_DURATION_SAMPLES = _SAMPLING_RATE  # 1 s minimum
_MAX_DURATION_SAMPLES = _SAMPLING_RATE * 15  # 15 s maximum


def _stream_download(url: str, dst: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "vodai-worker/1.0"})
    with urllib.request.urlopen(req, timeout=900) as r, dst.open("wb") as f:
        shutil.copyfileobj(r, f)


def _safe_zip_extract(zf: zipfile.ZipFile, dest: Path) -> None:
    """Zip Slip 対策: 全エントリの解決後パスが dest 配下であることを検証してから展開する。"""
    dest_resolved = dest.resolve()
    for member in zf.infolist():
        target = (dest_resolved / member.filename).resolve()
        if dest_resolved != target and dest_resolved not in target.parents:
            raise ValueError(f"Unsafe path in archive: {member.filename!r}")
    zf.extractall(dest_resolved)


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


def _predict_avd_batch(
    audio_paths: list[Path],
    model_name: str,
    device: str,
) -> list[tuple[float, float, float]]:
    import torch
    from transformers import Wav2Vec2Processor

    from src.infra.emotion import EmotionRegressionModel

    processor = Wav2Vec2Processor.from_pretrained(model_name)
    loaded = EmotionRegressionModel.from_pretrained(model_name)
    model = cast(EmotionRegressionModel, loaded.to(device))  # ty: ignore[invalid-argument-type]
    model.eval()

    results: list[tuple[float, float, float]] = []
    for path in audio_paths:
        signal, sr = sf.read(str(path))
        if signal.ndim > 1:
            signal = signal.mean(axis=1)
        signal = signal.astype(np.float32)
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
    parser = argparse.ArgumentParser(description="Prepare JSUT for Stage-1 pretrain")
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument(
        "--max-samples",
        type=int,
        default=3000,
        help="Maximum samples to process (JSUT is ~7700 total)",
    )
    parser.add_argument(
        "--archive-cache",
        default=None,
        help="Reuse an already-downloaded zip",
    )
    parser.add_argument(
        "--device",
        default="cpu",
        choices=["cpu", "cuda"],
    )
    parser.add_argument(
        "--base-model",
        default="audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
        help="Base emotion model for pseudo-labeling",
    )
    parser.add_argument(
        "--skip-pseudo-label",
        action="store_true",
        help="Only convert audio, skip pseudo-labeling",
    )
    args = parser.parse_args()

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        zip_path = Path(args.archive_cache) if args.archive_cache else td_path / "jsut.zip"
        if not zip_path.exists():
            print(f"Downloading {_URL}...")
            _stream_download(_URL, zip_path)
            print(f"  saved to {zip_path} ({zip_path.stat().st_size / 1e9:.2f} GB)")

        print("Extracting archive...")
        with zipfile.ZipFile(zip_path) as zf:
            _safe_zip_extract(zf, td_path)

        written_paths: list[Path] = []
        skipped = 0
        all_wavs = sorted(td_path.rglob("*.wav"))
        print(f"  {len(all_wavs)} wavs found in extracted zip")

        for wav_path in all_wavs:
            if len(written_paths) >= args.max_samples:
                break
            try:
                signal, sr = sf.read(str(wav_path))
            except Exception as e:
                print(f"  SKIP {wav_path.name}: {e}", file=sys.stderr)
                skipped += 1
                continue
            resampled = _resample(np.asarray(signal), int(sr))
            if resampled is None:
                skipped += 1
                continue
            out_name = f"jsut_{wav_path.stem}.wav"
            out_path = audio_dir / out_name
            sf.write(str(out_path), resampled, _SAMPLING_RATE, subtype="PCM_16")
            written_paths.append(out_path)
            if len(written_paths) % 500 == 0:
                print(f"  {len(written_paths)}/{args.max_samples} converted...")

        print(f"Audio conversion done: {len(written_paths)} saved, {skipped} skipped.")

        labels_path = out_dir / "labels.csv"
        if args.skip_pseudo_label:
            with labels_path.open("w", encoding="utf-8", newline="") as f:
                writer = csv.writer(f)
                writer.writerow(["path", "arousal", "dominance", "valence"])
                for p in written_paths:
                    rel = p.relative_to(out_dir)
                    writer.writerow([str(rel), "", "", ""])
            print(f"  wrote empty labels (skip-pseudo-label) to {labels_path}")
            return

        print(f"Pseudo-labeling with {args.base_model} on {args.device}...")
        batch_size = 100
        all_avd: list[tuple[float, float, float]] = []
        for batch_start in range(0, len(written_paths), batch_size):
            batch = written_paths[batch_start : batch_start + batch_size]
            all_avd.extend(_predict_avd_batch(batch, args.base_model, args.device))
            done = min(batch_start + batch_size, len(written_paths))
            print(f"  {done}/{len(written_paths)} labeled...")

        with labels_path.open("w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["path", "arousal", "dominance", "valence"])
            for p, (a, d, v) in zip(written_paths, all_avd, strict=True):
                rel = p.relative_to(out_dir)
                writer.writerow([str(rel), f"{a:.4f}", f"{d:.4f}", f"{v:.4f}"])
        print(f"Pseudo-labeling done. {labels_path}")


if __name__ == "__main__":
    main()
