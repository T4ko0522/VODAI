"""Evaluate base vs FT emotion model on JVNV dataset.

Downloads JVNV from HuggingFace, runs both models on each sample,
and compares CCC scores against ground truth AVD labels.

Usage:
    cd worker/
    uv run --group training python scripts/eval_jvnv.py
"""

from __future__ import annotations

import io
import os
import sys
import time
from pathlib import Path

# Force offline mode if HuggingFace Hub is down
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

import numpy as np
import soundfile as sf  # ty: ignore[unresolved-import]

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.infra.emotion import EmotionPredictor
from training.emotion.avd_mapping import map_category_to_avd
from training.emotion.model_registry import BASE_FT_MODEL, current_production_model

_WORKER_ROOT = Path(__file__).resolve().parent.parent

_BASE_MODEL = BASE_FT_MODEL
# current_production_model() returns a local path relative to ``worker/``.
_FT_MODEL = str(_WORKER_ROOT / current_production_model())
_SAMPLING_RATE = 16000


def _ccc(pred: np.ndarray, gold: np.ndarray) -> float:
    """Concordance Correlation Coefficient."""
    mean_pred = np.mean(pred)
    mean_gold = np.mean(gold)
    var_pred = np.var(pred)
    var_gold = np.var(gold)
    covariance = np.mean((pred - mean_pred) * (gold - mean_gold))
    denominator = var_pred + var_gold + (mean_pred - mean_gold) ** 2
    if denominator < 1e-10:
        return 0.0
    return float(2.0 * covariance / denominator)


def load_jvnv_split(split: str) -> list[tuple[np.ndarray, str]]:
    """Download JVNV split and return list of (signal_16k, emotion_label)."""
    from datasets import load_dataset  # ty: ignore[unresolved-import]

    hf_token = os.environ.get("HF_TOKEN") or None

    print(f"  Downloading JVNV split='{split}'...")
    ds = load_dataset(
        "asahi417/jvnv-emotional-speech-corpus",
        split=split,
        token=hf_token,
    )

    ds_no_audio = ds.remove_columns(["audio"])
    print(f"  {len(ds_no_audio)} samples found")

    import pyarrow as pa  # ty: ignore[unresolved-import]

    table: pa.Table = ds.data
    audio_column = table.column("audio")

    samples: list[tuple[np.ndarray, str]] = []

    for i in range(len(ds_no_audio)):
        emotion = ds_no_audio[i]["style"]
        audio_struct = audio_column[i].as_py()
        audio_bytes = audio_struct.get("bytes")
        if audio_bytes is None:
            continue

        try:
            signal, sr = sf.read(io.BytesIO(audio_bytes))
        except Exception:
            continue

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

        if len(signal) < _SAMPLING_RATE:
            continue

        samples.append((signal, emotion))

    return samples


def evaluate_model(
    predictor: EmotionPredictor,
    samples: list[tuple[np.ndarray, str]],
    model_label: str,
) -> tuple[np.ndarray, np.ndarray]:
    """Run model on all samples, return (predictions, ground_truths) as (N,3) arrays."""
    preds: list[list[float]] = []
    golds: list[list[float]] = []

    for i, (signal, emotion) in enumerate(samples):
        avd = map_category_to_avd(emotion, variant="japanese")
        ev = predictor.predict(signal)

        preds.append([ev.arousal, ev.dominance, ev.valence])
        golds.append([avd.arousal, avd.dominance, avd.valence])

        if (i + 1) % 100 == 0:
            print(f"    [{model_label}] {i + 1}/{len(samples)}")

    return np.array(preds), np.array(golds)


def print_results(
    split_name: str,
    n_samples: int,
    base_preds: np.ndarray,
    ft_preds: np.ndarray,
    golds: np.ndarray,
) -> None:
    """Print CCC comparison table."""
    dims = ["Arousal", "Dominance", "Valence"]

    print(f"\n{'=' * 64}")
    print(f"  JVNV split='{split_name}' ({n_samples} samples)")
    print(f"{'=' * 64}")
    print(f"  {'Dimension':<12} | {'Base CCC':>10} | {'FT CCC':>10} | {'Delta':>10}")
    print(f"  {'-' * 12}-+-{'-' * 10}-+-{'-' * 10}-+-{'-' * 10}")

    base_cccs: list[float] = []
    ft_cccs: list[float] = []

    for d, dim_name in enumerate(dims):
        b_ccc = _ccc(base_preds[:, d], golds[:, d])
        f_ccc = _ccc(ft_preds[:, d], golds[:, d])
        delta = f_ccc - b_ccc
        base_cccs.append(b_ccc)
        ft_cccs.append(f_ccc)
        marker = " **" if delta > 0.02 else " *" if delta > 0 else ""
        print(f"  {dim_name:<12} | {b_ccc:>10.4f} | {f_ccc:>10.4f} | {delta:>+10.4f}{marker}")

    base_mean = np.mean(base_cccs)
    ft_mean = np.mean(ft_cccs)
    delta_mean = ft_mean - base_mean
    marker = " **" if delta_mean > 0.02 else " *" if delta_mean > 0 else ""
    print(f"  {'-' * 12}-+-{'-' * 10}-+-{'-' * 10}-+-{'-' * 10}")
    print(f"  {'Mean':<12} | {base_mean:>10.4f} | {ft_mean:>10.4f} | {delta_mean:>+10.4f}{marker}")
    print(f"{'=' * 64}")

    # Per-emotion breakdown
    print("\n  Per-emotion mean prediction (Arousal / Dominance / Valence):")
    # Collect unique emotions from gold values
    unique_golds = np.unique(golds, axis=0)
    for g in unique_golds:
        mask = np.all(golds == g, axis=1)
        n = int(np.sum(mask))
        b_mean = base_preds[mask].mean(axis=0)
        f_mean = ft_preds[mask].mean(axis=0)
        label = f"GT=({g[0]:.2f},{g[1]:.2f},{g[2]:.2f})"
        print(
            f"    {label:<28} n={n:>4}  "
            f"Base=({b_mean[0]:.3f},{b_mean[1]:.3f},{b_mean[2]:.3f})  "
            f"FT=({f_mean[0]:.3f},{f_mean[1]:.3f},{f_mean[2]:.3f})"
        )


def main() -> None:
    print("=" * 64)
    print("  JVNV Evaluation: Base vs FT model")
    print(f"  Base: {_BASE_MODEL}")
    print(f"  FT:   {_FT_MODEL}")
    print("=" * 64)

    # Try train split first (unseen data), then test split (training data)
    splits_to_eval: list[tuple[str, list[tuple[np.ndarray, str]]]] = []

    for split in ["train", "test"]:
        print(f"\nLoading JVNV split='{split}'...")
        try:
            samples = load_jvnv_split(split)
            if samples:
                splits_to_eval.append((split, samples))
        except Exception as e:
            print(f"  Split '{split}' not available: {e}")

    if not splits_to_eval:
        print("ERROR: No JVNV data available", file=sys.stderr)
        sys.exit(1)

    # Load models once
    print("\nLoading base model...")
    t0 = time.perf_counter()
    base_predictor = EmotionPredictor(model_name=_BASE_MODEL, device="cpu")
    print(f"  -> {time.perf_counter() - t0:.1f}s")

    print("Loading FT model...")
    t0 = time.perf_counter()
    ft_predictor = EmotionPredictor(model_name=_FT_MODEL, device="cpu")
    print(f"  -> {time.perf_counter() - t0:.1f}s")

    for split_name, samples in splits_to_eval:
        print(f"\nEvaluating on split='{split_name}' ({len(samples)} samples)...")

        print("  Running base model...")
        t0 = time.perf_counter()
        base_preds, golds = evaluate_model(base_predictor, samples, "Base")
        print(f"  -> {time.perf_counter() - t0:.1f}s")

        print("  Running FT model...")
        t0 = time.perf_counter()
        ft_preds, _ = evaluate_model(ft_predictor, samples, "FT")
        print(f"  -> {time.perf_counter() - t0:.1f}s")

        print_results(split_name, len(samples), base_preds, ft_preds, golds)


if __name__ == "__main__":
    main()
