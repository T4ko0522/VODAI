"""Pipeline type definitions."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal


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

    # ASR settings
    asr_backend: Literal["whisperx", "faster-whisper"] = "faster-whisper"
    whisper_model: str = "large-v3"
    whisper_device: Literal["cpu", "cuda"] = "cpu"
    whisper_compute_type: str = "float32"
    whisper_beam_size: int = 5
    whisper_temperature: float = 0.0
    whisper_vad_filter: bool = False
    whisperx_batch_size: int = 4

    # Scene detection settings
    scene_threshold: float = 27.0

    # Silence detection settings
    silence_db: float = -35.0
    silence_min_duration_sec: float = 0.4
