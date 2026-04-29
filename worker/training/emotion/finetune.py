"""Fine-tuning script for the emotion detection model.

Two-stage training:
  Stage 1 (optional): multilingual AVD-continuous pretrain
    (Quechua-SER / ESCorpus-PE / Dusha). Use ``--pretrain-variant standard``.
  Stage 2: Japanese FT on JVNV + VAC_train (speaker-disjoint).
    Use ``--variant japanese`` so the supervision matches how Japanese
    valence surfaces acoustically.

After Stage 2 the script evaluates the best checkpoint on an independent
``--test-dataset`` (e.g. VAC_test / uemura holdout) and writes a
``test_eval.json`` alongside the model.

Usage (two-stage v4 pipeline)::

    uv run --group training python -m training.emotion.finetune \\
        --pretrain-dataset ./data/stage1_combined \\
        --pretrain-variant standard \\
        --pretrain-epochs 3 --pretrain-lr 5e-6 \\
        --dataset ./data/stage2_combined \\
        --variant japanese \\
        --test-dataset ./data/vac_test \\
        --output ./models/emotion-ja-v4 \\
        --epochs 10 --lr 1e-5 --seed 42 --device cuda

Architecture:
  Base: audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim
  Strategy: Freeze lower layers, fine-tune top N + regression head
  Loss: MSE on AVD continuous values
  Metric: CCC (Concordance Correlation Coefficient)
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path
from typing import cast

import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset, random_split
from transformers import Wav2Vec2Processor

# Reuse model classes from infra (same architecture for training)
from src.infra.emotion import EmotionRegressionModel
from training.emotion.avd_mapping import MappingVariant
from training.emotion.dataset import EmotionSample, load_dataset, load_wav_signal
from training.emotion.model_registry import BASE_FT_MODEL

_BASE_MODEL = BASE_FT_MODEL
_SAMPLING_RATE = 16000


class _EmotionDataset(Dataset[dict[str, torch.Tensor]]):
    """PyTorch dataset wrapper for emotion samples."""

    def __init__(
        self,
        samples: list[EmotionSample],
        processor: Wav2Vec2Processor,
        max_length_sec: float = 10.0,
    ) -> None:
        self._samples = samples
        self._processor = processor
        self._max_samples = int(max_length_sec * _SAMPLING_RATE)

    def __len__(self) -> int:
        return len(self._samples)

    def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:  # ty: ignore[invalid-method-override]
        sample = self._samples[idx]
        signal = load_wav_signal(sample.audio_path)

        # Truncate to max length
        if len(signal) > self._max_samples:
            signal = signal[: self._max_samples]

        inputs = self._processor(
            signal, sampling_rate=_SAMPLING_RATE, return_tensors="pt", padding=True
        )
        input_values = inputs["input_values"].squeeze(0)

        target = torch.tensor(
            [sample.target.arousal, sample.target.dominance, sample.target.valence],
            dtype=torch.float32,
        )

        return {"input_values": input_values, "labels": target}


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


def _freeze_encoder_layers(model: EmotionRegressionModel, unfreeze_top_n: int = 2) -> None:
    """Freeze wav2vec2 encoder except top N transformer layers."""
    for param in model.wav2vec2.parameters():
        param.requires_grad = False

    # Unfreeze top N layers
    layers = model.wav2vec2.encoder.layers
    total_layers = len(layers)
    for layer in cast(list, layers[total_layers - unfreeze_top_n :]):
        for param in layer.parameters():
            param.requires_grad = True

    # Always unfreeze classifier
    for param in model.classifier.parameters():
        param.requires_grad = True


def _collate_fn(
    batch: list[dict[str, torch.Tensor]],
) -> dict[str, torch.Tensor]:
    """Pad input_values to same length within batch."""
    max_len = max(item["input_values"].shape[0] for item in batch)

    padded_inputs = []
    labels = []
    for item in batch:
        iv = item["input_values"]
        pad_size = max_len - iv.shape[0]
        if pad_size > 0:
            iv = torch.nn.functional.pad(iv, (0, pad_size), value=0.0)
        padded_inputs.append(iv)
        labels.append(item["labels"])

    return {
        "input_values": torch.stack(padded_inputs),
        "labels": torch.stack(labels),
    }


def _set_all_seeds(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def train(
    dataset_dir: str,
    output_dir: str,
    epochs: int = 10,
    batch_size: int = 4,
    lr: float = 1e-5,
    unfreeze_top_n: int = 2,
    val_split: float = 0.1,
    device: str = "cpu",
    base_model: str = _BASE_MODEL,
    variant: MappingVariant = "standard",
    seed: int = 42,
    val_dataset_dir: str | None = None,
) -> None:
    """Run fine-tuning.

    Args:
        base_model: HuggingFace model ID or local path to start from.
            Use a Stage 1 output path for two-stage training.
        variant: Category → AVD mapping variant applied when the dataset
            CSV only ships categorical labels.
        seed: Reproducibility seed. Applied to random_split and the
            Python / NumPy / Torch RNGs.
        val_dataset_dir: Optional path to a separate validation set. When
            provided, ``val_split`` is ignored and no samples are held
            out from the training dataset.
    """
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    _set_all_seeds(seed)

    print(f"Loading dataset from {dataset_dir} (variant={variant})...")
    samples = load_dataset(dataset_dir, variant=variant)
    print(f"  {len(samples)} samples loaded")

    if len(samples) < 10:
        print("ERROR: Need at least 10 samples for training", file=sys.stderr)
        sys.exit(1)

    print(f"Loading model from {base_model}...")
    processor = Wav2Vec2Processor.from_pretrained(base_model)
    _loaded = EmotionRegressionModel.from_pretrained(base_model)
    model = cast(EmotionRegressionModel, _loaded.to(device))  # ty: ignore[invalid-argument-type]
    _freeze_encoder_layers(model, unfreeze_top_n=unfreeze_top_n)

    trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
    total = sum(p.numel() for p in model.parameters())
    print(f"  Trainable parameters: {trainable:,} / {total:,}")

    dataset = _EmotionDataset(samples, processor)

    if val_dataset_dir is not None:
        print(f"Loading fixed validation set from {val_dataset_dir} (variant={variant})...")
        val_samples = load_dataset(val_dataset_dir, variant=variant)
        print(f"  {len(val_samples)} val samples")
        train_ds: Dataset = dataset
        val_ds: Dataset = _EmotionDataset(val_samples, processor)
    else:
        val_size = max(1, int(len(dataset) * val_split))
        train_size = len(dataset) - val_size
        generator = torch.Generator().manual_seed(seed)
        train_ds, val_ds = random_split(dataset, [train_size, val_size], generator=generator)
        print(f"  random_split seed={seed}: train={train_size} val={val_size}")

    train_loader = DataLoader(train_ds, batch_size=batch_size, shuffle=True, collate_fn=_collate_fn)
    val_loader = DataLoader(val_ds, batch_size=batch_size, shuffle=False, collate_fn=_collate_fn)

    optimizer = torch.optim.AdamW(filter(lambda p: p.requires_grad, model.parameters()), lr=lr)
    loss_fn = torch.nn.MSELoss()

    best_val_ccc = -1.0
    history: list[dict[str, float]] = []

    for epoch in range(epochs):
        # Train
        model.train()
        train_loss = 0.0
        for batch in train_loader:
            input_values = batch["input_values"].to(device)
            labels = batch["labels"].to(device)

            _, logits = model(input_values)
            loss = loss_fn(logits, labels)

            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            train_loss += loss.item()

        avg_train_loss = train_loss / len(train_loader)

        # Validate
        model.eval()
        all_preds: list[np.ndarray] = []
        all_labels: list[np.ndarray] = []
        val_loss = 0.0

        with torch.no_grad():
            for batch in val_loader:
                input_values = batch["input_values"].to(device)
                labels = batch["labels"].to(device)

                _, logits = model(input_values)
                loss = loss_fn(logits, labels)
                val_loss += loss.item()

                all_preds.append(logits.cpu().numpy())
                all_labels.append(labels.cpu().numpy())

        avg_val_loss = val_loss / max(len(val_loader), 1)
        preds = np.concatenate(all_preds, axis=0)
        labels_np = np.concatenate(all_labels, axis=0)

        ccc_arousal = _ccc(preds[:, 0], labels_np[:, 0])
        ccc_dominance = _ccc(preds[:, 1], labels_np[:, 1])
        ccc_valence = _ccc(preds[:, 2], labels_np[:, 2])
        ccc_mean = (ccc_arousal + ccc_dominance + ccc_valence) / 3.0

        epoch_info = {
            "epoch": epoch + 1,
            "train_loss": avg_train_loss,
            "val_loss": avg_val_loss,
            "ccc_arousal": ccc_arousal,
            "ccc_dominance": ccc_dominance,
            "ccc_valence": ccc_valence,
            "ccc_mean": ccc_mean,
        }
        history.append(epoch_info)

        print(
            f"  epoch {epoch + 1}/{epochs} | "
            f"train_loss={avg_train_loss:.4f} val_loss={avg_val_loss:.4f} | "
            f"CCC a={ccc_arousal:.3f} d={ccc_dominance:.3f} v={ccc_valence:.3f} "
            f"mean={ccc_mean:.3f}"
        )

        if ccc_mean > best_val_ccc:
            best_val_ccc = ccc_mean
            model.save_pretrained(output_path / "best")
            processor.save_pretrained(output_path / "best")
            print(f"    -> saved best model (CCC mean={ccc_mean:.3f})")

    # Save final model + training history
    model.save_pretrained(output_path / "final")
    processor.save_pretrained(output_path / "final")

    history_path = output_path / "training_history.json"
    history_path.write_text(json.dumps(history, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Training complete. Best CCC mean={best_val_ccc:.3f}")
    print(f"Models saved to {output_path}")


def evaluate_on_test(
    model_dir: str,
    test_dataset_dir: str,
    variant: MappingVariant,
    device: str,
    batch_size: int = 4,
) -> dict[str, object]:
    """Load ``model_dir`` and score it on an independent test set.

    Returns a result dict suitable for JSON persistence. Computes CCC per
    dimension and MAE per emotion label when the test CSV includes an
    ``emotion`` column (e.g. VAC_test speaker-disjoint holdout).
    """
    print(f"\nEvaluating {model_dir} on {test_dataset_dir} (variant={variant})...")
    samples = load_dataset(test_dataset_dir, variant=variant)
    if not samples:
        raise RuntimeError(f"No samples loaded from {test_dataset_dir}")
    print(f"  {len(samples)} test samples")

    processor = Wav2Vec2Processor.from_pretrained(model_dir)
    loaded = EmotionRegressionModel.from_pretrained(model_dir)
    model = cast(EmotionRegressionModel, loaded.to(device))  # ty: ignore[invalid-argument-type]
    model.eval()

    ds = _EmotionDataset(samples, processor)
    loader = DataLoader(ds, batch_size=batch_size, shuffle=False, collate_fn=_collate_fn)

    all_preds: list[np.ndarray] = []
    all_labels: list[np.ndarray] = []
    with torch.no_grad():
        for batch in loader:
            input_values = batch["input_values"].to(device)
            labels = batch["labels"].to(device)
            _, logits = model(input_values)
            all_preds.append(logits.cpu().numpy())
            all_labels.append(labels.cpu().numpy())

    preds = np.concatenate(all_preds, axis=0)
    golds = np.concatenate(all_labels, axis=0)

    ccc_a = _ccc(preds[:, 0], golds[:, 0])
    ccc_d = _ccc(preds[:, 1], golds[:, 1])
    ccc_v = _ccc(preds[:, 2], golds[:, 2])
    ccc_mean = float(np.mean([ccc_a, ccc_d, ccc_v]))

    # Per-emotion MAE (only populated when the CSV has an emotion column).
    emotions = _read_emotion_column(test_dataset_dir)
    per_emotion_mae: dict[str, float] = {}
    if emotions and len(emotions) == len(samples):
        for label in sorted(set(emotions)):
            mask = np.array([e == label for e in emotions])
            if not mask.any():
                continue
            per_emotion_mae[label] = round(float(np.mean(np.abs(preds[mask] - golds[mask]))), 4)

    result: dict[str, object] = {
        "test_dataset": test_dataset_dir,
        "variant": variant,
        "n_samples": len(samples),
        "model_dir": model_dir,
        "ccc_arousal": round(ccc_a, 4),
        "ccc_dominance": round(ccc_d, 4),
        "ccc_valence": round(ccc_v, 4),
        "ccc_mean": round(ccc_mean, 4),
        "mae_per_emotion": per_emotion_mae,
    }
    print(
        f"  CCC a={ccc_a:.4f} d={ccc_d:.4f} v={ccc_v:.4f} mean={ccc_mean:.4f}"
    )
    if per_emotion_mae:
        print(f"  MAE per emotion: {per_emotion_mae}")
    return result


def _read_emotion_column(dataset_dir: str) -> list[str]:
    """Return the emotion column from labels.csv, preserving row order.

    Rows without an emotion entry produce empty strings so the index
    aligns with ``load_dataset`` output.
    """
    import csv

    labels_path = Path(dataset_dir) / "labels.csv"
    emotions: list[str] = []
    with labels_path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames is None or "emotion" not in reader.fieldnames:
            return []
        for row in reader:
            audio_path = Path(dataset_dir) / row.get("path", "")
            if not audio_path.exists():
                continue
            emotions.append(row.get("emotion", "").strip())
    return emotions


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune emotion detection model")
    parser.add_argument("--dataset", required=True, help="Stage 2 labeled dataset")
    parser.add_argument("--output", required=True, help="Output directory for model")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--lr", type=float, default=1e-5)
    parser.add_argument("--unfreeze-top-n", type=int, default=2)
    parser.add_argument("--val-split", type=float, default=0.1)
    parser.add_argument(
        "--val-dataset",
        default=None,
        help="Optional fixed validation dataset (overrides --val-split)",
    )
    parser.add_argument(
        "--test-dataset",
        default=None,
        help="Optional holdout test dataset (e.g. VAC_test / uemura); "
        "evaluated on the best Stage-2 checkpoint after training",
    )
    parser.add_argument("--device", default="cpu", choices=["cpu", "cuda"])
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--variant",
        choices=["standard", "japanese"],
        default="japanese",
        help="Category → AVD variant for Stage 2 (default: japanese)",
    )

    # Stage 1: multilingual AVD pretrain (optional)
    parser.add_argument(
        "--pretrain-dataset",
        default=None,
        help="Stage 1 multilingual AVD dataset (Quechua/ESCorpus/Dusha combined)",
    )
    parser.add_argument("--pretrain-epochs", type=int, default=3)
    parser.add_argument("--pretrain-lr", type=float, default=5e-6)
    parser.add_argument(
        "--pretrain-variant",
        choices=["standard", "japanese"],
        default="standard",
        help="Category → AVD variant for Stage 1 (default: standard)",
    )
    args = parser.parse_args()

    base_model = _BASE_MODEL

    # Stage 1: multilingual AVD pretrain
    if args.pretrain_dataset:
        print("=" * 60)
        print("Stage 1: multilingual AVD pretrain")
        print("=" * 60)
        pretrain_output = str(Path(args.output) / "stage1")
        train(
            dataset_dir=args.pretrain_dataset,
            output_dir=pretrain_output,
            epochs=args.pretrain_epochs,
            batch_size=args.batch_size,
            lr=args.pretrain_lr,
            unfreeze_top_n=args.unfreeze_top_n,
            val_split=args.val_split,
            device=args.device,
            base_model=base_model,
            variant=args.pretrain_variant,
            seed=args.seed,
        )
        base_model = str(Path(pretrain_output) / "best")
        print()

    # Stage 2: Japanese FT
    if args.pretrain_dataset:
        print("=" * 60)
        print("Stage 2: Japanese FT")
        print("=" * 60)

    train(
        dataset_dir=args.dataset,
        output_dir=args.output,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        unfreeze_top_n=args.unfreeze_top_n,
        val_split=args.val_split,
        device=args.device,
        base_model=base_model,
        variant=args.variant,
        seed=args.seed,
        val_dataset_dir=args.val_dataset,
    )

    # Holdout test eval on best Stage-2 checkpoint
    if args.test_dataset:
        best_dir = str(Path(args.output) / "best")
        result = evaluate_on_test(
            model_dir=best_dir,
            test_dataset_dir=args.test_dataset,
            variant=args.variant,
            device=args.device,
            batch_size=args.batch_size,
        )
        test_eval_path = Path(args.output) / "test_eval.json"
        test_eval_path.write_text(
            json.dumps(result, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"\nSaved test eval to {test_eval_path}")


if __name__ == "__main__":
    main()
