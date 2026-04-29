"""Evaluate emotion model on Voice Actress Corpus (VAC).

Loads the prepared VAC dataset (run prepare_vac.py first), runs the
specified FT model and optionally the base model, then reports
CCC per dimension and per-emotion MAE.

Usage:
    # prerequisite (once):
    uv run --group training python -m training.emotion.prepare_vac --output ./data/vac

    # single-model eval (default v3):
    uv run --group training python scripts/eval_vac.py

    # compare base vs FT:
    uv run --group training python scripts/eval_vac.py --compare

    # choose FT model:
    uv run --group training python scripts/eval_vac.py --model v2 --compare

    # save results as JSON:
    uv run --group training python scripts/eval_vac.py --model v3 --compare \\
        --output ./worker/models/emotion-ja-v3/vac_eval.json
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import sys
import time
from pathlib import Path
from typing import cast

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.infra.emotion import EmotionPredictor  # noqa: E402
from training.emotion.avd_mapping import (  # noqa: E402
    AVDTarget,
    MappingVariant,
    map_category_to_avd,
)
from training.emotion.dataset import load_wav_signal  # noqa: E402
from training.emotion.model_registry import (  # noqa: E402
    BASE_FT_MODEL,
    EMOTION_MODELS,
)

_WORKER_ROOT = Path(__file__).resolve().parent.parent
_BASE_MODEL = BASE_FT_MODEL
# label -> absolute path on disk; only FT entries (i.e. not the audeering base).
_MODELS: dict[str, str] = {
    entry.label: str(_WORKER_ROOT / entry.name_or_path)
    for entry in EMOTION_MODELS
    if entry.status != "external"
}

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("eval_vac")


def _ccc(pred: np.ndarray, gold: np.ndarray) -> float:
    mean_p = float(np.mean(pred))
    mean_g = float(np.mean(gold))
    var_p = float(np.var(pred))
    var_g = float(np.var(gold))
    cov = float(np.mean((pred - mean_p) * (gold - mean_g)))
    denom = var_p + var_g + (mean_p - mean_g) ** 2
    if denom < 1e-10:
        return 0.0
    return 2.0 * cov / denom


def _load_vac_samples(
    data_dir: Path,
    variant: MappingVariant = "japanese",
) -> list[tuple[np.ndarray, str, AVDTarget]]:
    """Load VAC samples from a directory prepared by prepare_vac.py.

    Returns list of (signal_16k, category_label, avd_target).
    """
    labels_path = data_dir / "labels.csv"
    if not labels_path.exists():
        raise FileNotFoundError(
            f"{labels_path} not found. Run prepare_vac.py to create the dataset."
        )

    samples: list[tuple[np.ndarray, str, AVDTarget]] = []
    with labels_path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            audio_path = data_dir / row["path"]
            if not audio_path.exists():
                continue
            emotion = row["emotion"].strip().lower()
            signal = load_wav_signal(audio_path)
            avd = map_category_to_avd(emotion, variant=variant)
            samples.append((signal, emotion, avd))
    return samples


def _predict_all(
    predictor: EmotionPredictor,
    samples: list[tuple[np.ndarray, str, AVDTarget]],
    model_label: str,
) -> np.ndarray:
    """Run predictor on all samples, return (N, 3) predictions in A/D/V order."""
    preds: list[list[float]] = []
    for i, (signal, _, _) in enumerate(samples):
        ev = predictor.predict(signal)
        preds.append([ev.arousal, ev.dominance, ev.valence])
        if (i + 1) % 100 == 0:
            logger.info("  [%s] %d/%d", model_label, i + 1, len(samples))
    return np.array(preds, dtype=np.float64)


def _summary(
    preds: np.ndarray,
    golds: np.ndarray,
    emotions: list[str],
) -> dict[str, float | dict[str, float]]:
    ccc_a = _ccc(preds[:, 0], golds[:, 0])
    ccc_d = _ccc(preds[:, 1], golds[:, 1])
    ccc_v = _ccc(preds[:, 2], golds[:, 2])
    ccc_mean = (ccc_a + ccc_d + ccc_v) / 3.0

    # Per-emotion MAE: mean of |pred_dim - gt_dim| averaged across dims.
    per_emotion_mae: dict[str, float] = {}
    for label in sorted(set(emotions)):
        mask = np.array([e == label for e in emotions])
        if not mask.any():
            continue
        mae = float(np.mean(np.abs(preds[mask] - golds[mask])))
        per_emotion_mae[label] = round(mae, 4)

    return {
        "ccc_arousal": round(ccc_a, 4),
        "ccc_dominance": round(ccc_d, 4),
        "ccc_valence": round(ccc_v, 4),
        "ccc_mean": round(ccc_mean, 4),
        "mae_per_emotion": per_emotion_mae,
    }


def _print_summary(label: str, stats: dict[str, float | dict[str, float]]) -> None:
    print(f"\n--- {label} ---")
    print(
        f"  CCC  arousal={stats['ccc_arousal']:.4f} "
        f"dominance={stats['ccc_dominance']:.4f} "
        f"valence={stats['ccc_valence']:.4f} "
        f"mean={stats['ccc_mean']:.4f}"
    )
    mae = cast(dict[str, float], stats["mae_per_emotion"])
    print("  MAE per emotion:")
    for emo, v in mae.items():
        print(f"    {emo:<8}: {v:.4f}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate emotion model on VAC")
    parser.add_argument(
        "--model",
        default="v5",
        help=(
            "Registry label (v1/v2/v3/v4/v5) or path/HuggingFace id. "
            "See training.emotion.model_registry for the full list."
        ),
    )
    parser.add_argument(
        "--compare",
        action="store_true",
        help="Also evaluate the base audeering model for comparison",
    )
    parser.add_argument(
        "--data-dir",
        default=str(_WORKER_ROOT / "data" / "vac"),
        help="Prepared VAC dataset directory (from prepare_vac.py)",
    )
    parser.add_argument(
        "--device",
        default="cpu",
        choices=["cpu", "cuda"],
    )
    parser.add_argument(
        "--output",
        default=None,
        help="Optional JSON path to persist results",
    )
    parser.add_argument(
        "--variant",
        default="japanese",
        choices=["standard", "japanese"],
        help=(
            "Category → AVD mapping variant used to build the ground truth. "
            "Default 'japanese' matches Stage-2 FT targets; use 'standard' "
            "to compare against English-aligned AVD values."
        ),
    )
    args = parser.parse_args()

    model_path = _MODELS.get(args.model, args.model)
    data_dir = Path(args.data_dir)

    logger.info("Loading VAC dataset from %s (variant=%s)", data_dir, args.variant)
    samples = _load_vac_samples(data_dir, variant=args.variant)
    if not samples:
        print("ERROR: no samples loaded from VAC data dir", file=sys.stderr)
        sys.exit(1)
    logger.info("  %d samples loaded", len(samples))
    emotions = [e for _, e, _ in samples]
    golds = np.array(
        [[a.arousal, a.dominance, a.valence] for _, _, a in samples],
        dtype=np.float64,
    )

    logger.info("FT model: %s", model_path)
    t0 = time.perf_counter()
    ft_predictor = EmotionPredictor(model_name=model_path, device=args.device)
    logger.info("  loaded in %.1fs", time.perf_counter() - t0)

    t0 = time.perf_counter()
    ft_preds = _predict_all(ft_predictor, samples, f"FT({args.model})")
    logger.info("FT inference done in %.1fs", time.perf_counter() - t0)

    ft_stats = _summary(ft_preds, golds, emotions)

    result: dict[str, object] = {
        "dataset": "vac",
        "variant": args.variant,
        "n_samples": len(samples),
        "ft_model": str(model_path),
        "ft": ft_stats,
    }

    if args.compare:
        logger.info("Base model: %s", _BASE_MODEL)
        t0 = time.perf_counter()
        base_predictor = EmotionPredictor(model_name=_BASE_MODEL, device=args.device)
        logger.info("  loaded in %.1fs", time.perf_counter() - t0)

        t0 = time.perf_counter()
        base_preds = _predict_all(base_predictor, samples, "Base")
        logger.info("Base inference done in %.1fs", time.perf_counter() - t0)

        base_stats = _summary(base_preds, golds, emotions)
        result["base_model"] = _BASE_MODEL
        result["base"] = base_stats
        _print_summary(f"Base [{_BASE_MODEL}]", base_stats)

    _print_summary(f"FT [{args.model}]", ft_stats)

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\nSaved results to {out_path}")


if __name__ == "__main__":
    main()
