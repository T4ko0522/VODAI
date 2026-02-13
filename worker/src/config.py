"""Configuration management for VODAI worker."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from src.pipeline.types import RunnerConfig
from src.utils.time import generate_run_id


def create_config(
    input_file: str | Path,
    out_dir: str | Path | None = None,
    asr_backend: Literal["whisperx", "faster-whisper"] = "faster-whisper",
    whisper_model: str = "large-v3",
    whisper_device: Literal["cpu", "cuda"] = "cpu",
    whisper_compute_type: str = "float32",
    whisper_beam_size: int = 5,
    whisper_temperature: float = 0.0,
    whisper_vad_filter: bool = False,
    whisperx_batch_size: int = 4,
    scene_threshold: float = 27.0,
    silence_db: float = -35.0,
    silence_min_duration_sec: float = 0.4,
) -> RunnerConfig:
    """Create a RunnerConfig from parameters."""
    input_path = Path(input_file)

    if out_dir:
        output_path = Path(out_dir).resolve()
    else:
        output_path = (Path("runs") / generate_run_id()).resolve()

    return RunnerConfig(
        input_file=input_path,
        out_dir=output_path,
        asr_backend=asr_backend,
        whisper_model=whisper_model,
        whisper_device=whisper_device,
        whisper_compute_type=whisper_compute_type,
        whisper_beam_size=whisper_beam_size,
        whisper_temperature=whisper_temperature,
        whisper_vad_filter=whisper_vad_filter,
        whisperx_batch_size=whisperx_batch_size,
        scene_threshold=scene_threshold,
        silence_db=silence_db,
        silence_min_duration_sec=silence_min_duration_sec,
    )
