"""Fine-tuning script for emotion detection model on Japanese data.

Supports two-phase training:
  Phase 1 (optional): Domain adaptation on ReazonSpeech pseudo-labels
  Phase 2: Fine-tune on labeled emotion data (JVNV)

Usage (single phase):
    cd worker/
    uv run python -m training.emotion.finetune \
        --dataset ./data/jvnv \
        --output ./models/emotion-ja \
        --epochs 10 \
        --lr 1e-5 \
        --device cuda

Usage (two-phase):
    cd worker/
    uv run python -m training.emotion.finetune \
        --pretrain-dataset ./data/reazonspeech \
        --pretrain-epochs 3 \
        --pretrain-lr 5e-6 \
        --dataset ./data/jvnv \
        --output ./models/emotion-ja \
        --epochs 10 \
        --lr 1e-5 \
        --device cuda

Architecture:
    Base: audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim
    Strategy: Freeze lower transformer layers, fine-tune top N layers + regression head
    Loss: MSE on AVD continuous values
    Metric: CCC (Concordance Correlation Coefficient)
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import cast

import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset, random_split
from transformers import Wav2Vec2Processor

# Reuse model classes from infra (same architecture for training)
from src.infra.emotion_model import _EmotionModel
from training.emotion.dataset import EmotionSample, load_dataset, load_wav_signal

_BASE_MODEL = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim"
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


def _freeze_encoder_layers(model: _EmotionModel, unfreeze_top_n: int = 2) -> None:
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
) -> None:
    """Run fine-tuning.

    Args:
        base_model: HuggingFace model ID or local path to start from.
                    Use a local path (e.g. from phase 1) for two-phase training.
    """
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    print(f"Loading dataset from {dataset_dir}...")
    samples = load_dataset(dataset_dir)
    print(f"  {len(samples)} samples loaded")

    if len(samples) < 10:
        print("ERROR: Need at least 10 samples for training", file=sys.stderr)
        sys.exit(1)

    print(f"Loading model from {base_model}...")
    processor = Wav2Vec2Processor.from_pretrained(base_model)
    _loaded = _EmotionModel.from_pretrained(base_model)
    model = cast(_EmotionModel, _loaded.to(device))  # ty: ignore[invalid-argument-type]
    _freeze_encoder_layers(model, unfreeze_top_n=unfreeze_top_n)

    trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
    total = sum(p.numel() for p in model.parameters())
    print(f"  Trainable parameters: {trainable:,} / {total:,}")

    dataset = _EmotionDataset(samples, processor)
    val_size = max(1, int(len(dataset) * val_split))
    train_size = len(dataset) - val_size
    train_ds, val_ds = random_split(dataset, [train_size, val_size])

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


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune emotion detection model")
    parser.add_argument("--dataset", required=True, help="Path to labeled dataset (e.g. JVNV)")
    parser.add_argument("--output", required=True, help="Output directory for model")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--lr", type=float, default=1e-5)
    parser.add_argument("--unfreeze-top-n", type=int, default=2)
    parser.add_argument("--val-split", type=float, default=0.1)
    parser.add_argument("--device", default="cpu", choices=["cpu", "cuda"])

    # Phase 1: Domain adaptation (optional)
    parser.add_argument(
        "--pretrain-dataset",
        default=None,
        help="Path to pseudo-labeled dataset for domain adaptation (e.g. ReazonSpeech)",
    )
    parser.add_argument("--pretrain-epochs", type=int, default=3)
    parser.add_argument("--pretrain-lr", type=float, default=5e-6)
    args = parser.parse_args()

    base_model = _BASE_MODEL

    # Phase 1: Domain adaptation on pseudo-labeled data
    if args.pretrain_dataset:
        print("=" * 60)
        print("Phase 1: Domain adaptation")
        print("=" * 60)
        pretrain_output = str(Path(args.output) / "pretrain")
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
        )
        base_model = str(Path(pretrain_output) / "best")
        print()

    # Phase 2: Fine-tune on labeled emotion data
    if args.pretrain_dataset:
        print("=" * 60)
        print("Phase 2: Fine-tune on labeled data")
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
    )


if __name__ == "__main__":
    main()
