"""Silence detection using ffmpeg."""

from __future__ import annotations

import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

from src.errors import PermanentError
from src.utils.command import run_command
from src.utils.io import write_json

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


def parse_silence(
    stderr_text: str,
    db_threshold: float,
    min_duration_sec: float,
) -> list[dict[str, Any]]:
    """Parse ffmpeg silencedetect output."""
    start_re = re.compile(r"silence_start:\s*([0-9.]+)")
    end_re = re.compile(r"silence_end:\s*([0-9.]+)")

    starts: list[float] = []
    silences: list[dict[str, Any]] = []

    for line in stderr_text.splitlines():
        start_match = start_re.search(line)
        if start_match:
            starts.append(float(start_match.group(1)))
            continue

        end_match = end_re.search(line)
        if end_match and starts:
            start_sec = starts.pop(0)
            end_sec = float(end_match.group(1))
            silences.append(
                {
                    "start_ms": int(start_sec * 1000),
                    "end_ms": int(end_sec * 1000),
                    "db_threshold": db_threshold,
                    "min_duration_ms": int(min_duration_sec * 1000),
                }
            )

    silences.sort(key=lambda item: item["start_ms"])
    return silences


def detect_silence(config: RunnerConfig, logs_dir: Path) -> dict[str, str]:
    """Detect silence periods in audio."""
    silence_log = logs_dir / "ffmpeg_silencedetect.log"
    db_text = f"{config.silence_db}dB"
    filter_spec = f"silencedetect=noise={db_text}:d={config.silence_min_duration_sec}"

    proc = run_command(
        args=[
            "ffmpeg",
            "-i",
            str(config.out_dir / "audio.wav"),
            "-af",
            filter_spec,
            "-f",
            "null",
            "-",
        ],
        log_path=silence_log,
        timeout_sec=600,
    )

    if proc.returncode != 0:
        raise PermanentError(
            "ffmpeg silencedetect failed. see logs/ffmpeg_silencedetect.log",
            step="detect_silence",
        )

    silences = parse_silence(
        stderr_text=proc.stderr,
        db_threshold=config.silence_db,
        min_duration_sec=config.silence_min_duration_sec,
    )

    payload = {"silences": silences}
    silence_path = config.out_dir / "silence.json"
    write_json(silence_path, payload)

    return {"silence": str(silence_path), "phase4_log": str(silence_log)}
