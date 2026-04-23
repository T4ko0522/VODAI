"""Compare Voxtral and Chirp 3 transcription on a short audio/video clip.

Cuts the first N seconds of the input, runs both ASR engines, and
burns a dual-track subtitle (top=Voxtral, bottom=Chirp 3) into a
comparison video via ffmpeg.

Usage:
    cd worker/
    uv run --env-file .env python scripts/compare_asr.py <input.mp4> \\
        [--duration 60] [--out <path.mp4>]

Constraints:
    - Chirp 3 synchronous ``Recognize`` supports up to ~1 minute audio,
      so ``--duration`` defaults to 60 and should not exceed this.
    - Expects MISTRAL_API_KEY, GOOGLE_APPLICATION_CREDENTIALS,
      GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION in the environment.
"""

from __future__ import annotations

import argparse
import logging
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.domain.asr import Segment, TranscriptionResult, Word  # noqa: E402
from src.infra.chirp import ChirpClient  # noqa: E402
from src.infra.voxtral import VoxtralClient  # noqa: E402
from src.usecase.subtitle_assembly import AssemblyConfig, assemble_subtitles  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("compare_asr")

_SAMPLING_RATE = 16000


def _require_ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise SystemExit("ffmpeg not found on PATH. Install it first.")
    return path


def _cut_video(ffmpeg: str, src: Path, duration_sec: float, dst: Path) -> None:
    logger.info("cutting first %.1fs from video: %s -> %s", duration_sec, src.name, dst.name)
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(src),
            "-t",
            f"{duration_sec:.3f}",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            "-preset",
            "veryfast",
            str(dst),
        ],
        check=True,
    )


def _extract_audio(ffmpeg: str, src: Path, dst_wav: Path) -> None:
    logger.info("extracting audio: %s -> %s", src.name, dst_wav.name)
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(src),
            "-vn",
            "-ac",
            "1",
            "-ar",
            str(_SAMPLING_RATE),
            str(dst_wav),
        ],
        check=True,
    )


def _run_voxtral(audio_path: Path) -> TranscriptionResult:
    logger.info("running Voxtral...")
    started = time.perf_counter()
    client = VoxtralClient(model="voxtral-mini-latest")
    result = client.transcribe(audio_path=audio_path, diarize=False)
    assembled = assemble_subtitles(result.segments, AssemblyConfig())
    raw_words = [Word(start_ms=s.start_ms, end_ms=s.end_ms, text=s.text) for s in result.segments]
    result = replace(result, segments=assembled, words=raw_words)
    logger.info(
        "voxtral done in %.1fs: %d segments",
        time.perf_counter() - started,
        len(result.segments),
    )
    return result


def _run_chirp(audio_path: Path) -> TranscriptionResult:
    logger.info("running Chirp 3...")
    started = time.perf_counter()
    client = ChirpClient()
    result = client.transcribe(audio_path=audio_path)
    logger.info(
        "chirp done in %.1fs: %d segments",
        time.perf_counter() - started,
        len(result.segments),
    )
    return result


# ASS format requires single-line style definitions.
_ASS_HEADER = (
    "[Script Info]\n"
    "Title: ASR Compare (Voxtral vs Chirp 3)\n"
    "ScriptType: v4.00+\n"
    "PlayResX: 1920\n"
    "PlayResY: 1080\n"
    "\n"
    "[V4+ Styles]\n"
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"  # noqa: E501
    "Style: Top,Arial,44,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,0,8,20,20,40,1\n"  # noqa: E501
    "Style: Bottom,Arial,44,&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,0,2,20,20,40,1\n"  # noqa: E501
    "\n"
    "[Events]\n"
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
)


def _fmt_ass_ts(ms: int) -> str:
    h, rem = divmod(ms, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, cs = divmod(rem, 1000)
    return f"{h}:{m:02d}:{s:02d}.{cs // 10:02d}"


def _escape_ass(text: str) -> str:
    return text.replace("\n", " ").replace("{", "(").replace("}", ")")


def _segments_to_ass_events(segments: list[Segment], style: str, label: str) -> list[str]:
    lines: list[str] = []
    for seg in segments:
        if not seg.text.strip():
            continue
        start = _fmt_ass_ts(seg.start_ms)
        end = _fmt_ass_ts(seg.end_ms)
        text = _escape_ass(f"[{label}] {seg.text}")
        lines.append(f"Dialogue: 0,{start},{end},{style},,0,0,0,,{text}")
    return lines


def _write_ass(
    voxtral: TranscriptionResult,
    chirp: TranscriptionResult,
    dst: Path,
) -> None:
    events: list[str] = [_ASS_HEADER]
    events.extend(_segments_to_ass_events(voxtral.segments, "Top", "Voxtral"))
    events.extend(_segments_to_ass_events(chirp.segments, "Bottom", "Chirp3"))
    dst.write_text("\n".join(events), encoding="utf-8")
    logger.info(
        "ass written: %s (voxtral=%d, chirp=%d)",
        dst,
        len(voxtral.segments),
        len(chirp.segments),
    )


def _burn_ass(ffmpeg: str, video: Path, ass: Path, out: Path) -> None:
    ass_filter = str(ass).replace("\\", "/").replace(":", r"\:")
    vf = f"ass='{ass_filter}'"
    logger.info("burning subtitles: %s", out)
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(video),
            "-vf",
            vf,
            "-c:a",
            "copy",
            str(out),
        ],
        check=True,
    )


def _fmt_srt_ts(ms: int) -> str:
    h, rem = divmod(ms, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, ms_ = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms_:03d}"


def _write_srt(segments: list[Segment], dst: Path) -> None:
    lines: list[str] = []
    for i, seg in enumerate(segments, start=1):
        lines.append(str(i))
        lines.append(f"{_fmt_srt_ts(seg.start_ms)} --> {_fmt_srt_ts(seg.end_ms)}")
        lines.append(seg.text)
        lines.append("")
    dst.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare Voxtral vs Chirp 3")
    parser.add_argument("input", type=Path, help="Input mp4 path")
    parser.add_argument(
        "--duration",
        type=float,
        default=60.0,
        help="Clip length in seconds (default: 60, Chirp sync max ~60)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output video path (default: <input>_compare_asr.mp4)",
    )
    args = parser.parse_args()

    input_path: Path = args.input.resolve()
    if not input_path.exists():
        raise SystemExit(f"input not found: {input_path}")

    if args.duration > 60.0:
        logger.warning(
            "duration=%.1fs exceeds Chirp sync limit (~60s); expect API failure.",
            args.duration,
        )

    ffmpeg = _require_ffmpeg()
    out_path: Path = (
        args.out.resolve()
        if args.out
        else input_path.with_name(f"{input_path.stem}_compare_asr.mp4")
    )
    ass_path = input_path.with_name(f"{input_path.stem}_compare_asr.ass")

    with tempfile.TemporaryDirectory() as td:
        tdp = Path(td)
        clip_path = tdp / "clip.mp4"
        audio_path = tdp / "audio.wav"

        _cut_video(ffmpeg, input_path, args.duration, clip_path)
        _extract_audio(ffmpeg, clip_path, audio_path)

        voxtral_result = _run_voxtral(audio_path)
        chirp_result = _run_chirp(audio_path)

        _write_srt(
            voxtral_result.segments,
            input_path.with_name(f"{input_path.stem}_voxtral.srt"),
        )
        _write_srt(
            chirp_result.segments,
            input_path.with_name(f"{input_path.stem}_chirp3.srt"),
        )

        _write_ass(voxtral_result, chirp_result, ass_path)
        _burn_ass(ffmpeg, clip_path, ass_path, out_path)

    logger.info("done:")
    logger.info("  voxtral srt: %s", input_path.with_name(f"{input_path.stem}_voxtral.srt"))
    logger.info("  chirp3 srt:  %s", input_path.with_name(f"{input_path.stem}_chirp3.srt"))
    logger.info("  ass:         %s", ass_path)
    logger.info("  video:       %s", out_path)


if __name__ == "__main__":
    main()
