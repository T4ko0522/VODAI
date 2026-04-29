"""Environment-based settings for external services."""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass

_VALID_ASR_BACKENDS = ("voxtral", "chirp")


@dataclass(frozen=True)
class RedisSettings:
    """Redis connection settings."""

    host: str
    port: int
    password: str
    db: int


@dataclass(frozen=True)
class MinIOSettings:
    """MinIO connection settings."""

    endpoint: str
    access_key: str
    secret_key: str
    bucket: str
    secure: bool


@dataclass(frozen=True)
class ChirpSettings:
    """Google Cloud Speech-to-Text v2 (Chirp 3) settings."""

    project_id: str
    location: str
    model: str
    language: str
    gcs_bucket: str


@dataclass(frozen=True)
class WorkerSettings:
    """All external service settings for the job loop."""

    redis: RedisSettings
    minio: MinIOSettings
    asr_backend: str
    mistral_api_key: str
    chirp: ChirpSettings
    huggingface_token: str
    emotion_model: str
    emotion_device: str


def _require_env(key: str) -> str:
    """Get required environment variable or exit."""
    value = os.environ.get(key, "").strip()
    if not value:
        print(f"missing required env var: {key}", file=sys.stderr)
        sys.exit(1)
    return value


def _load_asr_backend() -> str:
    """Read ASR_BACKEND env var with validation. Defaults to ``chirp``."""
    raw = os.environ.get("ASR_BACKEND", "chirp").strip().lower()
    backend = raw or "chirp"
    if backend not in _VALID_ASR_BACKENDS:
        print(
            f"invalid ASR_BACKEND: {raw!r} (expected one of {_VALID_ASR_BACKENDS})",
            file=sys.stderr,
        )
        sys.exit(1)
    return backend


def load_settings() -> WorkerSettings:
    """Load settings from environment variables. Exits on missing required vars."""
    asr_backend = _load_asr_backend()

    if asr_backend == "voxtral":
        mistral_api_key = _require_env("MISTRAL_API_KEY")
    else:
        mistral_api_key = os.environ.get("MISTRAL_API_KEY", "").strip()

    if asr_backend == "chirp":
        gcp_project_id = _require_env("GCP_PROJECT_ID")
    else:
        gcp_project_id = os.environ.get("GCP_PROJECT_ID", "").strip()

    chirp = ChirpSettings(
        project_id=gcp_project_id,
        location=os.environ.get("CHIRP_LOCATION", "asia-south1").strip(),
        model=os.environ.get("CHIRP_MODEL", "chirp_3").strip(),
        language=os.environ.get("CHIRP_LANGUAGE", "ja-JP").strip(),
        gcs_bucket=os.environ.get("CHIRP_GCS_BUCKET", "").strip(),
    )

    return WorkerSettings(
        redis=RedisSettings(
            host=os.environ.get("REDIS_HOST", "localhost").strip(),
            port=int(os.environ.get("REDIS_PORT", "6379")),
            password=_require_env("REDIS_PASSWORD"),
            db=int(os.environ.get("REDIS_DB", "0")),
        ),
        minio=MinIOSettings(
            endpoint=_require_env("MINIO_ENDPOINT"),
            access_key=_require_env("MINIO_ACCESS_KEY"),
            secret_key=_require_env("MINIO_SECRET_KEY"),
            bucket=os.environ.get("MINIO_BUCKET", "vodai").strip(),
            secure=os.environ.get("MINIO_SECURE", "false").strip().lower() == "true",
        ),
        asr_backend=asr_backend,
        mistral_api_key=mistral_api_key,
        chirp=chirp,
        huggingface_token=_require_env("HF_TOKEN"),
        emotion_model=os.environ.get(
            "EMOTION_MODEL",
            "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
        ).strip(),
        emotion_device=os.environ.get("EMOTION_DEVICE", "cpu").strip(),
    )
