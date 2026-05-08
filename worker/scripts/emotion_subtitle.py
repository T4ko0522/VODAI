"""Analyze emotion per chunk from an mp4 and export subtitle-burned video.

Usage:
    # Single model
    uv run --group training python scripts/emotion_subtitle.py <input.mp4> [--model v3]

    # Compare base vs FT (top=base, bottom=FT)
    uv run --group training python scripts/emotion_subtitle.py <input.mp4> --compare v3
"""

from __future__ import annotations

import argparse
import logging
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

import librosa
import numpy as np

# このスクリプトは `python scripts/emotion_subtitle.py ...` で直接起動される。
# `python -m scripts.emotion_subtitle` 形式に書き換えれば sys.path 改変は
# 不要になるが、worker/ 配下の dev スクリプト群は historical に直接実行する
# 慣習で揃っており、移行する場合は scripts/ 全体の呼び出しを更新する必要が
# ある。Low 重要度 (実行時影響は限定的) のため、現状はこの一行で
# `from src...` が解決するようにしている。
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.domain.emotion import EmotionValue  # noqa: E402
from src.infra.emotion import EmotionPredictor  # noqa: E402
from training.emotion.model_registry import (  # noqa: E402
    BASE_FT_MODEL,
    EMOTION_MODELS,
)

_SAMPLING_RATE = 16000
_WORKER_ROOT = Path(__file__).resolve().parent.parent
_BASE_MODEL = BASE_FT_MODEL
_MODELS: dict[str, str] = {
    entry.label: str(_WORKER_ROOT / entry.name_or_path)
    for entry in EMOTION_MODELS
    if entry.status != "external"
}

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("emotion_subtitle")


@dataclass
class ChunkResult:
    start_ms: int
    end_ms: int
    emotion: EmotionValue
    label: str


def _require_ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise SystemExit("ffmpeg not found on PATH. Install it (e.g. `scoop install ffmpeg`).")
    return path


def _extract_audio(ffmpeg: str, src: Path, dst: Path) -> None:
    logger.info("extracting audio: %s -> %s", src, dst)
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(src),
            "-vn",
            "-ac",
            "1",
            "-ar",
            str(_SAMPLING_RATE),
            "-f",
            "wav",
            str(dst),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def _load_audio(path: Path) -> np.ndarray:
    signal, _ = librosa.load(str(path), sr=_SAMPLING_RATE, mono=True)
    return signal.astype(np.float32)


def _chunk_audio(signal: np.ndarray, chunk_sec: float) -> list[tuple[int, int, np.ndarray]]:
    chunk_samples = int(chunk_sec * _SAMPLING_RATE)
    chunks: list[tuple[int, int, np.ndarray]] = []
    total = len(signal)
    for i in range(0, total, chunk_samples):
        end = min(i + chunk_samples, total)
        if end - i < _SAMPLING_RATE:
            break
        start_ms = int(i / _SAMPLING_RATE * 1000)
        end_ms = int(end / _SAMPLING_RATE * 1000)
        chunks.append((start_ms, end_ms, signal[i:end]))
    return chunks


def _classify(emotion: EmotionValue) -> str:
    """Map AVD values to a coarse category label.

    Russell's circumplex-style mapping + dominance axis.
    """
    a = emotion.arousal
    d = emotion.dominance
    v = emotion.valence

    if v >= 0.55 and a >= 0.50:
        return "happy"
    if v <= 0.30 and a >= 0.60 and d >= 0.55:
        return "angry"
    if v <= 0.40 and a <= 0.45:
        return "sad"
    if v >= 0.55 and a <= 0.45:
        return "calm"
    return "neutral"


def _predict_chunks(
    predictor: EmotionPredictor,
    chunks: list[tuple[int, int, np.ndarray]],
    model_label: str,
) -> list[ChunkResult]:
    results: list[ChunkResult] = []
    for start_ms, end_ms, chunk in chunks:
        emotion = predictor.predict(chunk)
        label = _classify(emotion)
        results.append(ChunkResult(start_ms=start_ms, end_ms=end_ms, emotion=emotion, label=label))
    logger.info("[%s] %d chunks predicted", model_label, len(results))
    return results


# --- ASS subtitle for compare mode -------------------------------------------

# ASS 字幕形式は 1 行単位の仕様で改行/折返しを許容しないため、該当行のみ E501 を無効化
_ASS_HEADER = (
    "[Script Info]\n"
    "Title: Emotion Compare\n"
    "ScriptType: v4.00+\n"
    "PlayResX: 1920\n"
    "PlayResY: 1080\n"
    "\n"
    "[V4+ Styles]\n"
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"  # noqa: E501
    "Style: Top,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,0,8,20,20,20,1\n"  # noqa: E501
    "Style: Bottom,Arial,48,&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,0,2,20,20,20,1\n"  # noqa: E501
    "\n"
    "[Events]\n"
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
)


def _fmt_ass_ts(ms: int) -> str:
    h, rem = divmod(ms, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, cs = divmod(rem, 1000)
    return f"{h}:{m:02d}:{s:02d}.{cs // 10:02d}"


def _write_compare_ass(
    base_results: list[ChunkResult],
    ft_results: list[ChunkResult],
    base_label: str,
    ft_label: str,
    dst: Path,
) -> None:
    lines = [_ASS_HEADER]
    for b, f in zip(base_results, ft_results):
        start = _fmt_ass_ts(b.start_ms)
        end = _fmt_ass_ts(b.end_ms)
        b_text = f"[{base_label}] {b.label}  (A:{b.emotion.arousal:.2f} V:{b.emotion.valence:.2f})"
        f_text = f"[{ft_label}] {f.label}  (A:{f.emotion.arousal:.2f} V:{f.emotion.valence:.2f})"
        lines.append(f"Dialogue: 0,{start},{end},Top,,0,0,0,,{b_text}")
        lines.append(f"Dialogue: 0,{start},{end},Bottom,,0,0,0,,{f_text}")
    dst.write_text("\n".join(lines), encoding="utf-8")
    logger.info("ass written: %s (%d cues x2)", dst, len(base_results))


def _burn_ass(ffmpeg: str, video: Path, ass: Path, out: Path) -> None:
    ass_filter = str(ass).replace("\\", "/").replace(":", r"\:")
    vf = f"ass='{ass_filter}'"
    logger.info("burning subtitles: %s", out)
    subprocess.run(
        [ffmpeg, "-y", "-i", str(video), "-vf", vf, "-c:a", "copy", str(out)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


# --- SRT for single mode -----------------------------------------------------


def _fmt_srt_ts(ms: int) -> str:
    h, rem = divmod(ms, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, ms_ = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms_:03d}"


def _write_srt(results: list[ChunkResult], dst: Path) -> None:
    lines: list[str] = []
    for i, r in enumerate(results, start=1):
        lines.append(str(i))
        lines.append(f"{_fmt_srt_ts(r.start_ms)} --> {_fmt_srt_ts(r.end_ms)}")
        lines.append(f"{r.label}  (A:{r.emotion.arousal:.2f} V:{r.emotion.valence:.2f})")
        lines.append("")
    dst.write_text("\n".join(lines), encoding="utf-8")
    logger.info("srt written: %s (%d cues)", dst, len(results))


def _burn_srt(ffmpeg: str, video: Path, srt: Path, out: Path) -> None:
    srt_filter = str(srt).replace("\\", "/").replace(":", r"\:")
    vf = f"subtitles='{srt_filter}':force_style='FontSize=28,Outline=2,BorderStyle=1'"
    logger.info("burning subtitles: %s", out)
    subprocess.run(
        [ffmpeg, "-y", "-i", str(video), "-vf", vf, "-c:a", "copy", str(out)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


# --- main ---------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Input mp4 path")
    parser.add_argument(
        "--chunk", type=float, default=5.0, help="Chunk length in seconds (default: 5)"
    )
    parser.add_argument(
        "--model",
        choices=list(_MODELS.keys()),
        default="v5",
        help="Emotion model key (default: v5)",
    )
    parser.add_argument(
        "--compare",
        choices=list(_MODELS.keys()),
        default=None,
        help="Compare base model (top) vs FT model (bottom). e.g. --compare v3",
    )
    parser.add_argument("--device", default="cpu", help="Torch device: cpu or cuda (default: cpu)")
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Output video path",
    )
    args = parser.parse_args()

    input_path: Path = args.input.resolve()
    if not input_path.exists():
        raise SystemExit(f"input not found: {input_path}")

    ffmpeg = _require_ffmpeg()

    # Extract and load audio
    with tempfile.TemporaryDirectory() as td:
        audio_tmp = Path(td) / "audio.wav"
        _extract_audio(ffmpeg, input_path, audio_tmp)
        signal = _load_audio(audio_tmp)

    logger.info("audio duration: %.1fs", len(signal) / _SAMPLING_RATE)
    chunks = _chunk_audio(signal, args.chunk)
    if not chunks:
        raise SystemExit("no chunks produced (audio too short)")

    if args.compare:
        # --- Compare mode: base (top) vs FT (bottom) ---
        ft_key = args.compare
        ft_path = _MODELS[ft_key]

        output_path: Path = (
            args.output.resolve()
            if args.output
            else input_path.with_name(f"{input_path.stem}_compare_base_vs_{ft_key}.mp4")
        )
        ass_path = input_path.with_name(f"{input_path.stem}_compare.ass")

        logger.info("loading base model: %s", _BASE_MODEL)
        base_pred = EmotionPredictor(model_name=_BASE_MODEL, device=args.device)
        base_results = _predict_chunks(base_pred, chunks, "base")
        del base_pred

        logger.info("loading FT model: %s (%s)", ft_key, ft_path)
        ft_pred = EmotionPredictor(model_name=ft_path, device=args.device)
        ft_results = _predict_chunks(ft_pred, chunks, ft_key)
        del ft_pred

        _write_compare_ass(base_results, ft_results, "base", ft_key, ass_path)
        _burn_ass(ffmpeg, input_path, ass_path, output_path)

        logger.info("done:")
        logger.info("  ass:   %s", ass_path)
        logger.info("  video: %s", output_path)

    else:
        # --- Single model mode ---
        model_path = _MODELS[args.model]
        output_path = (
            args.output.resolve()
            if args.output
            else input_path.with_name(f"{input_path.stem}_emotion.mp4")
        )
        srt_path = input_path.with_name(f"{input_path.stem}_emotion.srt")

        logger.info("loading emotion model: %s (%s)", args.model, model_path)
        predictor = EmotionPredictor(model_name=model_path, device=args.device)
        results = _predict_chunks(predictor, chunks, args.model)

        _write_srt(results, srt_path)
        _burn_srt(ffmpeg, input_path, srt_path, output_path)

        logger.info("done:")
        logger.info("  srt:   %s", srt_path)
        logger.info("  video: %s", output_path)


if __name__ == "__main__":
    main()
