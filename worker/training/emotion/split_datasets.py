"""Split a prepared emotion dataset into train/test subsets.

Input is a directory written by one of the prepare_*.py scripts
(``labels.csv`` + ``audio/`` with each row containing at least a
``path`` column and, optionally, ``emotion`` / ``speaker`` columns).

Two split modes:

- ``speaker`` (recommended): hold out one or more speakers entirely so
  the test set contains no speaker seen during training. This is the
  correct way to measure cross-speaker generalization and avoids the
  v3 leak where 810/900 VAC samples appeared in both splits.

- ``random`` (fallback): stratified random split by emotion, fixed seed.
  Use when speaker information is unavailable.

Usage::

    # VAC: hold out uemura as the test speaker
    uv run --group training python -m training.emotion.split_datasets \\
        --source ./data/vac \\
        --train-out ./data/vac_train \\
        --test-out ./data/vac_test \\
        --mode speaker --holdout-speakers uemura

    # JVNV: hold out speaker f2
    uv run --group training python -m training.emotion.split_datasets \\
        --source ./data/jvnv \\
        --train-out ./data/jvnv_train \\
        --test-out ./data/jvnv_test \\
        --mode speaker --holdout-speakers f2

    # Stratified random (no speaker column)
    uv run --group training python -m training.emotion.split_datasets \\
        --source ./data/jvnv \\
        --train-out ./data/jvnv_train \\
        --test-out ./data/jvnv_test \\
        --mode random --test-ratio 0.2 --seed 42
"""

from __future__ import annotations

import argparse
import csv
import random
import shutil
import sys
from collections import Counter, defaultdict
from pathlib import Path


def _load_rows(labels_path: Path) -> tuple[list[str], list[dict[str, str]]]:
    with labels_path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames is None:
            raise ValueError(f"{labels_path} has no header")
        fieldnames = list(reader.fieldnames)
        rows = [row for row in reader]
    return fieldnames, rows


def _write_subset(
    src_dir: Path,
    out_dir: Path,
    fieldnames: list[str],
    rows: list[dict[str, str]],
) -> None:
    """Copy referenced audio files and write a filtered labels.csv."""
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    written = 0
    with (out_dir / "labels.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            rel = row["path"]
            src_audio = src_dir / rel
            if not src_audio.exists():
                print(f"  WARN: missing source audio {src_audio}", file=sys.stderr)
                continue
            dst_audio = out_dir / rel
            dst_audio.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_audio, dst_audio)
            writer.writerow(row)
            written += 1
    print(f"  wrote {written} rows to {out_dir}")


def _split_by_speaker(
    rows: list[dict[str, str]],
    holdout: set[str],
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    train: list[dict[str, str]] = []
    test: list[dict[str, str]] = []
    for row in rows:
        speaker = row.get("speaker", "").strip()
        if speaker in holdout:
            test.append(row)
        else:
            train.append(row)
    return train, test


def _split_random_stratified(
    rows: list[dict[str, str]],
    test_ratio: float,
    seed: int,
    strata_key: str,
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    buckets: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in rows:
        buckets[row.get(strata_key, "")].append(row)

    rng = random.Random(seed)
    train: list[dict[str, str]] = []
    test: list[dict[str, str]] = []
    for key, bucket in buckets.items():
        shuffled = bucket[:]
        rng.shuffle(shuffled)
        n_test = max(1, int(round(len(shuffled) * test_ratio)))
        test.extend(shuffled[:n_test])
        train.extend(shuffled[n_test:])
    return train, test


def _report(label: str, rows: list[dict[str, str]]) -> None:
    emotions = Counter(r.get("emotion", "") for r in rows)
    speakers = Counter(r.get("speaker", "") for r in rows)
    print(f"  {label}: n={len(rows)}")
    print(f"    emotions: {dict(emotions)}")
    print(f"    speakers: {dict(speakers)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Split emotion dataset")
    parser.add_argument("--source", required=True, help="Prepared dataset dir")
    parser.add_argument("--train-out", required=True, help="Output train dir")
    parser.add_argument("--test-out", required=True, help="Output test dir")
    parser.add_argument(
        "--mode",
        choices=["speaker", "random"],
        required=True,
        help="speaker-disjoint or stratified-random split",
    )
    parser.add_argument(
        "--holdout-speakers",
        nargs="*",
        default=[],
        help="Speaker IDs to hold out for test (required for --mode speaker)",
    )
    parser.add_argument(
        "--test-ratio",
        type=float,
        default=0.2,
        help="Test fraction for --mode random",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for --mode random",
    )
    parser.add_argument(
        "--strata",
        default="emotion",
        help="Column to stratify on for --mode random",
    )
    args = parser.parse_args()

    src_dir = Path(args.source)
    labels_path = src_dir / "labels.csv"
    if not labels_path.exists():
        print(f"ERROR: {labels_path} not found", file=sys.stderr)
        sys.exit(1)

    fieldnames, rows = _load_rows(labels_path)
    print(f"Loaded {len(rows)} rows from {labels_path}")
    print(f"  columns: {fieldnames}")

    if args.mode == "speaker":
        if "speaker" not in fieldnames:
            print(
                "ERROR: --mode speaker requires a 'speaker' column in labels.csv. "
                "Regenerate the dataset with an updated prepare_*.py.",
                file=sys.stderr,
            )
            sys.exit(1)
        if not args.holdout_speakers:
            print(
                "ERROR: --mode speaker requires --holdout-speakers",
                file=sys.stderr,
            )
            sys.exit(1)
        holdout = set(args.holdout_speakers)
        known = {r["speaker"].strip() for r in rows}
        missing = holdout - known
        if missing:
            print(
                f"ERROR: holdout speakers not present in dataset: {sorted(missing)}. "
                f"Known speakers: {sorted(known)}",
                file=sys.stderr,
            )
            sys.exit(1)
        train_rows, test_rows = _split_by_speaker(rows, holdout)
    else:
        if args.strata not in fieldnames:
            print(
                f"ERROR: strata column '{args.strata}' not in {fieldnames}",
                file=sys.stderr,
            )
            sys.exit(1)
        train_rows, test_rows = _split_random_stratified(
            rows,
            test_ratio=args.test_ratio,
            seed=args.seed,
            strata_key=args.strata,
        )

    print("\nSplit result:")
    _report("train", train_rows)
    _report("test", test_rows)

    print(f"\nWriting train → {args.train_out}")
    _write_subset(src_dir, Path(args.train_out), fieldnames, train_rows)
    print(f"Writing test → {args.test_out}")
    _write_subset(src_dir, Path(args.test_out), fieldnames, test_rows)
    print("Done.")


if __name__ == "__main__":
    main()
