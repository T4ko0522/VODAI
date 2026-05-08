"""Download and prepare Quechua-SER for emotion Stage-1 pretrain.

Source: https://figshare.com/articles/media/Quechua_Collao_for_Speech_Emotion_Recognition/20292516
License: CC BY 4.0 (no application required)
Labels : VAD continuous, 1-5 SAM scale, averaged across 4 annotators.

Output: labels.csv with columns (path, arousal, dominance, valence).

Usage::

    uv run --group training python -m training.emotion.prepare_quechua \\
        --output ./data/quechua_ser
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

import numpy as np
import soundfile as sf  # ty: ignore[unresolved-import]

_URL = "https://ndownloader.figshare.com/files/37361143"
_SAMPLING_RATE = 16000
_SAM_MIN, _SAM_MAX = 1.0, 5.0

_FILE_KEYS = ("file", "filename", "path", "audio", "wav", "utterance")
_VALENCE_KEYS = ("valence", "v", "pleasantness")
_AROUSAL_KEYS = ("arousal", "a", "activation")
_DOMINANCE_KEYS = ("dominance", "d", "control")


def _normalize_key(s: str) -> str:
    return s.strip().lower()


def _find_col(fieldnames: list[str], candidates: tuple[str, ...]) -> str | None:
    norm = {_normalize_key(f): f for f in fieldnames}
    for c in candidates:
        if c in norm:
            return norm[c]
    return None


def _sam_to_unit(x: float) -> float:
    return max(0.0, min(1.0, (x - _SAM_MIN) / (_SAM_MAX - _SAM_MIN)))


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


def _load_annotations(root: Path) -> tuple[dict[str, tuple[float, float, float]], list[str]]:
    """Return mapping stem→(arousal, dominance, valence) in [0,1] and CSV fieldnames."""
    import pandas as pd  # ty: ignore[unresolved-import]

    csv_candidates = list(root.rglob("*.csv"))
    if not csv_candidates:
        raise FileNotFoundError("No CSV label file found under the extracted archive")

    best_df: pd.DataFrame | None = None
    best_fields: list[str] = []
    for path in csv_candidates:
        df = pd.read_csv(path)
        fields = list(df.columns)
        if all(_find_col(fields, k) for k in (_FILE_KEYS, _VALENCE_KEYS, _AROUSAL_KEYS)):
            best_df = df
            best_fields = fields
            print(f"  using labels CSV: {path}")
            break

    if best_df is None:
        schema_lines = []
        for p in csv_candidates:
            try:
                cols = list(pd.read_csv(p).columns)
            except Exception as e:
                cols = [f"<read error: {e}>"]
            schema_lines.append(f"    {p.name}: {cols}")
        raise RuntimeError(
            "No CSV with expected columns (file/valence/arousal) was found.\n"
            "Inspected schemas:\n" + "\n".join(schema_lines)
        )

    file_col = _find_col(best_fields, _FILE_KEYS)
    v_col = _find_col(best_fields, _VALENCE_KEYS)
    a_col = _find_col(best_fields, _AROUSAL_KEYS)
    d_col = _find_col(best_fields, _DOMINANCE_KEYS)

    # Average across annotators (multiple rows may share the same file).
    assert file_col is not None and v_col is not None and a_col is not None
    agg_cols = [v_col, a_col] + ([d_col] if d_col else [])

    # Coerce VAD columns to numeric so stray malformed entries become NaN
    # instead of poisoning the whole column (Quechua Labels.csv has at
    # least one row like "2.333.333.333" that pandas reads as object).
    for col in agg_cols:
        best_df[col] = pd.to_numeric(best_df[col], errors="coerce")
    before = len(best_df)
    best_df = best_df.dropna(subset=agg_cols)
    dropped = before - len(best_df)
    if dropped:
        print(f"  dropped {dropped} row(s) with non-numeric VAD values")

    avg = best_df.groupby(file_col)[agg_cols].mean().reset_index()

    out: dict[str, tuple[float, float, float]] = {}
    for _, row in avg.iterrows():
        stem = Path(str(row[file_col])).stem
        a = _sam_to_unit(float(row[a_col]))
        v = _sam_to_unit(float(row[v_col]))
        d = _sam_to_unit(float(row[d_col])) if d_col else 0.5
        out[stem] = (a, d, v)
    return out, best_fields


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
    if len(signal) < _SAMPLING_RATE:
        return None
    return signal


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare Quechua-SER")
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument(
        "--archive-cache",
        default=None,
        help="Reuse an already-downloaded zip instead of fetching again",
    )
    args = parser.parse_args()

    out_dir = Path(args.output)
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        zip_path = Path(args.archive_cache) if args.archive_cache else td_path / "quechua.zip"
        if not zip_path.exists():
            print(f"Downloading {_URL}...")
            _stream_download(_URL, zip_path)
            print(f"  saved to {zip_path} ({zip_path.stat().st_size / 1e9:.2f} GB)")

        print("Extracting archive...")
        with zipfile.ZipFile(zip_path) as zf:
            _safe_zip_extract(zf, td_path)
        extract_root = td_path

        print("Loading annotations...")
        labels, _ = _load_annotations(extract_root)
        print(f"  {len(labels)} unique utterances labeled")

        labels_path = out_dir / "labels.csv"
        written = 0
        skipped = 0
        with labels_path.open("w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["path", "arousal", "dominance", "valence"])

            for wav_path in sorted(extract_root.rglob("*.wav")):
                stem = wav_path.stem
                if stem not in labels:
                    skipped += 1
                    continue
                try:
                    signal, sr = sf.read(str(wav_path))
                except Exception as e:
                    print(f"  SKIP {wav_path.name}: {e}", file=sys.stderr)
                    skipped += 1
                    continue
                resampled = _resample(signal, sr)
                if resampled is None:
                    skipped += 1
                    continue
                out_name = f"quechua_{stem}.wav"
                sf.write(
                    str(audio_dir / out_name),
                    resampled,
                    _SAMPLING_RATE,
                    subtype="PCM_16",
                )
                a, d, v = labels[stem]
                writer.writerow([
                    f"audio/{out_name}",
                    f"{a:.4f}",
                    f"{d:.4f}",
                    f"{v:.4f}",
                ])
                written += 1
                if written % 500 == 0:
                    print(f"  {written} written...")

    print(f"\nDone. {written} samples, {skipped} skipped.")
    print(f"  {labels_path}")


if __name__ == "__main__":
    main()
