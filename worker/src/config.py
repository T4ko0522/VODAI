"""Configuration management for VODAI worker."""

from __future__ import annotations

from pathlib import Path

from src.infra.emotion import DEFAULT_EMOTION_MODEL
from src.pipeline.types import ASRBackend, RunnerConfig
from src.utils.time import generate_run_id


def create_config(
    input_file: str | Path,
    out_dir: str | Path | None = None,
    *,
    asr_backend: ASRBackend = "chirp",
    asr_context_bias: list[str] | None = None,
    mistral_api_key: str = "",
    gcp_project_id: str = "",
    chirp_location: str = "asia-south1",
    chirp_model: str = "chirp_3",
    chirp_language: str = "ja-JP",
    chirp_gcs_bucket: str = "",
    huggingface_token: str = "",
    diarize: bool = True,
    emotion_model: str = DEFAULT_EMOTION_MODEL,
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
        asr_backend=asr_backend,
        asr_context_bias=asr_context_bias,
        mistral_api_key=mistral_api_key,
        gcp_project_id=gcp_project_id,
        chirp_location=chirp_location,
        chirp_model=chirp_model,
        chirp_language=chirp_language,
        chirp_gcs_bucket=chirp_gcs_bucket,
        huggingface_token=huggingface_token,
        diarize=diarize,
        emotion_model=emotion_model,
        emotion_device=emotion_device,
        scene_threshold=scene_threshold,
        silence_db=silence_db,
        silence_min_duration_sec=silence_min_duration_sec,
    )
