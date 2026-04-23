"""Merge multiple emotion datasets into a single training directory.

Copies audio files and concatenates labels.csv from each source. Source
CSVs may have heterogeneous schemas (e.g. a VAD-continuous set mixed
with a categorical one); the merged labels.csv uses the union of
fieldnames and leaves unknown columns blank for rows from datasets that
do not provide them.

Usage::

    uv run --group training python -m training.emotion.merge_datasets \\
        --sources ./data/jvnv ./data/vac_train \\
        --output ./data/ja_stage2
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

    # Pass 1: discover the union of columns across every source.
    per_source_rows: list[tuple[Path, list[str], list[dict[str, str]]]] = []
    union_fields: list[str] = ["path"]
    seen_fields: set[str] = {"path"}
    for src in args.sources:
        src_dir = Path(src)
        src_labels = src_dir / "labels.csv"
        if not src_labels.exists():
            print(f"WARN: {src_labels} not found, skipping")
            continue
        with src_labels.open(encoding="utf-8") as in_f:
            reader = csv.DictReader(in_f)
            fieldnames = list(reader.fieldnames or [])
            rows = list(reader)
        for name in fieldnames:
            if name not in seen_fields:
                seen_fields.add(name)
                union_fields.append(name)
        per_source_rows.append((src_dir, fieldnames, rows))

    if not per_source_rows:
        print("ERROR: no valid source datasets found")
        return

    labels_path = out_dir / "labels.csv"
    total = 0
    with labels_path.open("w", encoding="utf-8", newline="") as out_f:
        writer = csv.DictWriter(out_f, fieldnames=union_fields)
        writer.writeheader()

        for src_dir, _, rows in per_source_rows:
            prefix = src_dir.name
            print(f"Merging {prefix}...")
            count = 0
            for row in rows:
                rel_path = row.get("path", "")
                if not rel_path:
                    continue
                src_audio = src_dir / rel_path
                if not src_audio.exists():
                    continue

                new_name = f"{prefix}_{Path(src_audio).name}"
                dst_audio = audio_dir / new_name
                shutil.copy2(src_audio, dst_audio)

                merged_row = {name: row.get(name, "") for name in union_fields}
                merged_row["path"] = f"audio/{new_name}"
                writer.writerow(merged_row)
                count += 1
            print(f"  -> {count} samples")
            total += count

    print(f"\nDone. {total} total samples in {out_dir}")
    print(f"  columns: {union_fields}")


if __name__ == "__main__":
    main()
