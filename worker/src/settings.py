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
class WorkerSettings:
    """All external service settings for the job loop."""

    redis: RedisSettings
    minio: MinIOSettings
    mistral_api_key: str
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
        mistral_api_key=_require_env("MISTRAL_API_KEY"),
        huggingface_token=_require_env("HF_TOKEN"),
        emotion_model=os.environ.get(
            "EMOTION_MODEL",
            "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
        ).strip(),
        emotion_device=os.environ.get("EMOTION_DEVICE", "cpu").strip(),
    )
