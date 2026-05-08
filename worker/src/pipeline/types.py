"""Pipeline type definitions."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal

from src.infra.emotion import DEFAULT_EMOTION_MODEL

ASRBackend = Literal["voxtral", "chirp"]


@dataclass
class PhaseResult:
    """Result of a single pipeline phase."""

    name: str
    started_at_utc: str
    completed_at_utc: str
    duration_ms: int
    status: str
    parameters: dict[str, Any]
    artifacts: dict[str, str]
    note: str | None = None


@dataclass
class MetaState:
    """Pipeline execution metadata and state."""

    run_id: str
    created_at_utc: str
    input_file: str
    command: str
    status: str = "running"
    artifacts: dict[str, str] = field(default_factory=dict)
    phases: list[PhaseResult] = field(default_factory=list)
    error: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        """Convert to dictionary for JSON serialization."""
        return {
            "run_id": self.run_id,
            "created_at_utc": self.created_at_utc,
            "input_file": self.input_file,
            "command": self.command,
            "status": self.status,
            "artifacts": self.artifacts,
            "phases": [asdict(phase) for phase in self.phases],
            "error": self.error,
        }


@dataclass
class RunnerConfig:
    """Configuration for pipeline execution."""

    input_file: Path
    out_dir: Path

    # ASR backend selection. "chirp" uses Google Cloud Speech-to-Text v2
    # (Chirp 3); "voxtral" uses the Mistral Voxtral API. Context bias terms
    # are forwarded to whichever backend is selected.
    asr_backend: ASRBackend = "chirp"
    asr_context_bias: list[str] | None = None

    # Voxtral (Mistral API) settings
    mistral_api_key: str = ""

    # Chirp 3 (Google Cloud Speech-to-Text v2) settings
    gcp_project_id: str = ""
    chirp_location: str = "asia-south1"
    chirp_model: str = "chirp_3"
    chirp_language: str = "ja-JP"
    chirp_gcs_bucket: str = ""

    # Speaker diarization (pyannote-audio). Runs after ASR and attaches
    # speaker_id to each phrase segment. Disable to skip pyannote entirely
    # for faster iterations / no-HF-token env.
    diarize: bool = True
    huggingface_token: str = ""
    # diarize_device は pyannote のデバイス指定。emotion_device とは別概念
    # （pyannote と wav2vec2 は別モデル / 別 GPU メモリ要件）。空文字なら
    # emotion_device の値にフォールバックする（既存挙動と互換）。
    diarize_device: str = ""

    # Emotion detection settings
    emotion_model: str = DEFAULT_EMOTION_MODEL
    emotion_device: str = "cpu"

    # Scene detection settings
    scene_threshold: float = 27.0

    # Silence detection settings
    silence_db: float = -35.0
    silence_min_duration_sec: float = 0.4
