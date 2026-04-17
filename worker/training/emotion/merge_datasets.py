"""Merge multiple emotion datasets into a single training directory.

Copies audio files and concatenates labels.csv from multiple source datasets.

Usage:
    cd worker/
    uv run python -m training.emotion.merge_datasets \
        --sources ./data/jvnv ./data/vac \
        --output ./data/combined
"""

from __future__ import annotations

import argparse
import csv
import shutil
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="Merge emotion datasets")
    parser.add_argument("--sources", nargs="+", required=True, help="Source dataset dirs")
    parser.add_argument("--output", required=True, help="Output merged directory")
    args = parser.parse_args()

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    labels_path = out_dir / "labels.csv"
    total = 0

    with open(labels_path, "w", encoding="utf-8", newline="") as out_f:
        writer = csv.writer(out_f)
        header_written = False

        for src in args.sources:
            src_dir = Path(src)
            src_labels = src_dir / "labels.csv"
            if not src_labels.exists():
                print(f"WARN: {src_labels} not found, skipping")
                continue

            print(f"Merging {src_dir.name}...")
            count = 0

            with open(src_labels, encoding="utf-8") as in_f:
                reader = csv.reader(in_f)
                header = next(reader)
                if not header_written:
                    writer.writerow(header)
                    header_written = True

                for row in reader:
                    rel_path = row[0]
                    src_audio = src_dir / rel_path
                    if not src_audio.exists():
                        continue

                    # Prefix with dataset name to avoid collisions
                    prefix = src_dir.name
                    new_name = f"{prefix}_{src_audio.name}"
                    dst_audio = audio_dir / new_name
                    shutil.copy2(src_audio, dst_audio)

                    row[0] = f"audio/{new_name}"
                    writer.writerow(row)
                    count += 1

            print(f"  -> {count} samples")
            total += count

    print(f"\nDone. {total} total samples in {out_dir}")


if __name__ == "__main__":
    main()
