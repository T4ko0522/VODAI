"""Configuration management for VODAI worker."""

from __future__ import annotations

from pathlib import Path

from src.pipeline.types import RunnerConfig
from src.utils.time import generate_run_id


def create_config(
    input_file: str | Path,
    out_dir: str | Path | None = None,
    chirp_project_id: str = "",
    chirp_location: str = "asia-south1",
    chirp_model: str = "chirp_3",
    chirp_gcs_bucket: str = "",
    chirp_language_code: str = "ja-JP",
    huggingface_token: str = "",
    diarize: bool = True,
    asr_context_bias: list[str] | None = None,
    emotion_model: str = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
    emotion_device: str = "cpu",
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
        chirp_project_id=chirp_project_id,
        chirp_location=chirp_location,
        chirp_model=chirp_model,
        chirp_gcs_bucket=chirp_gcs_bucket,
        chirp_language_code=chirp_language_code,
        huggingface_token=huggingface_token,
        diarize=diarize,
        asr_context_bias=asr_context_bias,
        emotion_model=emotion_model,
        emotion_device=emotion_device,
        scene_threshold=scene_threshold,
        silence_db=silence_db,
        silence_min_duration_sec=silence_min_duration_sec,
    )
