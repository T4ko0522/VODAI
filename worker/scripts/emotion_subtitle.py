"""Analyze emotion per chunk from an mp4 and export subtitle-burned video.

Usage:
    uv run --group training python scripts/emotion_subtitle.py <input.mp4> [--chunk 5] [--model v2]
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

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.domain.emotion import EmotionValue  # noqa: E402
from src.infra.emotion_model import EmotionPredictor  # noqa: E402

_SAMPLING_RATE = 16000
_WORKER_ROOT = Path(__file__).resolve().parent.parent
_MODELS: dict[str, str] = {
    "v1": str(_WORKER_ROOT / "emotion-ja" / "best"),
    "v2": str(_WORKER_ROOT / "emotion-ja-v2" / "best"),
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
            "-i", str(src),
            "-vn",
            "-ac", "1",
            "-ar", str(_SAMPLING_RATE),
            "-f", "wav",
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
        # Require at least 1 second of audio for stable prediction.
        if end - i < _SAMPLING_RATE:
            break
        start_ms = int(i / _SAMPLING_RATE * 1000)
        end_ms = int(end / _SAMPLING_RATE * 1000)
        chunks.append((start_ms, end_ms, signal[i:end]))
    return chunks


def _classify(emotion: EmotionValue) -> str:
    """Map AVD values to a coarse category label.

    Russell's circumplex-style mapping + dominance axis.
    Thresholds tuned for v2 model (neutral/happy reliable, angry weak).

    Key insight from avd_mapping.py targets:
      anger:   A=0.80  D=0.70  V=0.15  (high arousal, HIGH dominance, low valence)
      fear:    A=0.75  D=0.25  V=0.15  (high arousal, LOW dominance, low valence)
      neutral: A=0.50  D=0.50  V=0.50
    Without dominance, high-A low-V speech gets mis-labeled as angry.
    """
    a = emotion.arousal
    d = emotion.dominance
    v = emotion.valence

    if v >= 0.60 and a >= 0.55:
        return "happy"
    if v <= 0.40 and a >= 0.55 and d >= 0.50:
        return "angry"
    if v <= 0.40 and a <= 0.45:
        return "sad"
    if v >= 0.60 and a <= 0.45:
        return "calm"
    return "neutral"


def _fmt_ts(ms: int) -> str:
    h, rem = divmod(ms, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, ms_ = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms_:03d}"


def _write_srt(results: list[ChunkResult], dst: Path) -> None:
    lines: list[str] = []
    for i, r in enumerate(results, start=1):
        lines.append(str(i))
        lines.append(f"{_fmt_ts(r.start_ms)} --> {_fmt_ts(r.end_ms)}")
        lines.append(
            f"{r.label}  (A:{r.emotion.arousal:.2f} V:{r.emotion.valence:.2f})"
        )
        lines.append("")
    dst.write_text("\n".join(lines), encoding="utf-8")
    logger.info("srt written: %s (%d cues)", dst, len(results))


def _burn_subtitles(ffmpeg: str, video: Path, srt: Path, out: Path) -> None:
    # Escape Windows path for ffmpeg subtitles filter:
    #   backslash -> forward slash, then escape the drive colon.
    srt_filter = str(srt).replace("\\", "/").replace(":", r"\:")
    vf = f"subtitles='{srt_filter}':force_style='FontSize=28,Outline=2,BorderStyle=1'"
    logger.info("burning subtitles: %s", out)
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i", str(video),
            "-vf", vf,
            "-c:a", "copy",
            str(out),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Input mp4 path")
    parser.add_argument(
        "--chunk", type=float, default=5.0, help="Chunk length in seconds (default: 5)"
    )
    parser.add_argument(
        "--model",
        choices=list(_MODELS.keys()),
        default="v2",
        help="Emotion model key (default: v2)",
    )
    parser.add_argument(
        "--device", default="cpu", help="Torch device: cpu or cuda (default: cpu)"
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Output video path (default: <input>_emotion.mp4 next to input)",
    )
    parser.add_argument(
        "--keep-audio", action="store_true", help="Keep extracted wav file"
    )
    args = parser.parse_args()

    input_path: Path = args.input.resolve()
    if not input_path.exists():
        raise SystemExit(f"input not found: {input_path}")

    model_path = _MODELS[args.model]
    output_path: Path = (
        args.output.resolve()
        if args.output
        else input_path.with_name(f"{input_path.stem}_emotion.mp4")
    )
    srt_path = input_path.with_name(f"{input_path.stem}_emotion.srt")

    ffmpeg = _require_ffmpeg()

    with tempfile.TemporaryDirectory() as td:
        audio_tmp = Path(td) / "audio.wav"
        _extract_audio(ffmpeg, input_path, audio_tmp)

        if args.keep_audio:
            kept = input_path.with_name(f"{input_path.stem}_audio.wav")
            shutil.copy2(audio_tmp, kept)
            logger.info("kept audio: %s", kept)

        signal = _load_audio(audio_tmp)

    duration_sec = len(signal) / _SAMPLING_RATE
    logger.info("audio duration: %.1fs", duration_sec)

    chunks = _chunk_audio(signal, args.chunk)
    if not chunks:
        raise SystemExit("no chunks produced (audio too short)")

    logger.info("loading emotion model: %s (%s)", args.model, model_path)
    predictor = EmotionPredictor(model_name=model_path, device=args.device)

    results: list[ChunkResult] = []
    logger.info("predicting %d chunks...", len(chunks))
    for start_ms, end_ms, chunk in chunks:
        emotion = predictor.predict(chunk)
        label = _classify(emotion)
        results.append(
            ChunkResult(start_ms=start_ms, end_ms=end_ms, emotion=emotion, label=label)
        )
        logger.info(
            "  %5.1f-%5.1fs  A=%.3f D=%.3f V=%.3f  -> %s",
            start_ms / 1000,
            end_ms / 1000,
            emotion.arousal,
            emotion.dominance,
            emotion.valence,
            label,
        )

    _write_srt(results, srt_path)
    _burn_subtitles(ffmpeg, input_path, srt_path, output_path)

    logger.info("done:")
    logger.info("  srt:   %s", srt_path)
    logger.info("  video: %s", output_path)


if __name__ == "__main__":
    main()
