"""Environment-based settings for external services."""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass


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
    """Google Cloud Speech-to-Text (Chirp 3) settings.

    ``gcs_bucket`` is only required when audio length exceeds the sync
    ``recognize`` API's ~1 minute limit; long audio is transcribed via
    ``batch_recognize`` which needs a GCS staging bucket.
    """

    project_id: str
    location: str
    model: str
    gcs_bucket: str
    language_code: str


@dataclass(frozen=True)
class WorkerSettings:
    """All external service settings for the job loop."""

    redis: RedisSettings
    minio: MinIOSettings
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


def load_settings() -> WorkerSettings:
    """Load settings from environment variables. Exits on missing required vars."""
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
        chirp=ChirpSettings(
            project_id=_require_env("GCP_PROJECT_ID"),
            location=os.environ.get("CHIRP_LOCATION", "asia-south1").strip(),
            model=os.environ.get("CHIRP_MODEL", "chirp_3").strip(),
            gcs_bucket=os.environ.get("CHIRP_GCS_BUCKET", "").strip(),
            language_code=os.environ.get("CHIRP_LANGUAGE_CODE", "ja-JP").strip(),
        ),
        huggingface_token=_require_env("HF_TOKEN"),
        emotion_model=os.environ.get(
            "EMOTION_MODEL",
            "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
        ).strip(),
        emotion_device=os.environ.get("EMOTION_DEVICE", "cpu").strip(),
    )
