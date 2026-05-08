"""Audio extraction using ffmpeg."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

from src.errors import PermanentError
from src.utils.command import run_command

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


def detect_input_duration_ms(input_file: Path, logs_dir: Path) -> int | None:
    """Detect input file duration using ffprobe."""
    ffprobe_log = logs_dir / "ffprobe_duration.log"
    args = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(input_file),
    ]
    proc = run_command(args=args, log_path=ffprobe_log, timeout_sec=120)

    if proc.returncode != 0:
        return None

    raw = proc.stdout.strip()
    if not raw:
        return None

    try:
        return int(float(raw) * 1000)
    except ValueError:
        return None


def extract_audio(config: RunnerConfig, logs_dir: Path) -> dict[str, str]:
    """Extract audio from video file as 16kHz mono WAV."""
    out_audio = config.out_dir / "audio.wav"
    ffmpeg_log = logs_dir / "ffmpeg_extract_audio.log"

    proc = run_command(
        args=[
            "ffmpeg",
            "-y",
            "-i",
            str(config.input_file),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(out_audio),
        ],
        log_path=ffmpeg_log,
        timeout_sec=600,
    )

    if proc.returncode != 0:
        # 入力ファイルの破損 / コーデック不一致が主因のため permanent 扱い。
        raise PermanentError(
            "ffmpeg failed to extract audio. see logs/ffmpeg_extract_audio.log",
            step="extract_audio",
        )

    return {"audio": str(out_audio), "phase1_log": str(ffmpeg_log)}
