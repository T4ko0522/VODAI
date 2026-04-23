"""Tests for src.settings."""

from __future__ import annotations

import os
from unittest import mock

import pytest

from src.settings import load_settings


def _base_env() -> dict[str, str]:
    """Minimal valid environment variables."""
    return {
        "REDIS_PASSWORD": "testpass",
        "MINIO_ENDPOINT": "localhost:9000",
        "MINIO_ACCESS_KEY": "minioadmin",
        "MINIO_SECRET_KEY": "minioadmin",
        "GCP_PROJECT_ID": "vodai-test",
        "HF_TOKEN": "hf-test-token",
    }


def test_load_settings_defaults() -> None:
    """Default values are applied when optional vars are absent."""
    with mock.patch.dict(os.environ, _base_env(), clear=True):
        s = load_settings()

    assert s.redis.host == "localhost"
    assert s.redis.port == 6379
    assert s.redis.password == "testpass"
    assert s.redis.db == 0
    assert s.minio.bucket == "vodai"
    assert s.minio.secure is False
    assert s.chirp.project_id == "vodai-test"
    assert s.chirp.location == "asia-south1"
    assert s.chirp.model == "chirp_3"
    assert s.chirp.language_code == "ja-JP"
    assert s.chirp.gcs_bucket == ""
    assert s.huggingface_token == "hf-test-token"
    assert "wav2vec2" in s.emotion_model
    assert s.emotion_device == "cpu"


def test_load_settings_custom_values() -> None:
    """Custom values override defaults."""
    env = {
        **_base_env(),
        "REDIS_HOST": "redis-host",
        "REDIS_PORT": "6380",
        "REDIS_DB": "2",
        "MINIO_BUCKET": "custom-bucket",
        "MINIO_SECURE": "true",
        "CHIRP_LOCATION": "europe-west2",
        "CHIRP_MODEL": "chirp_3",
        "CHIRP_GCS_BUCKET": "vodai-chirp-stg",
        "CHIRP_LANGUAGE_CODE": "en-US",
        "EMOTION_DEVICE": "cuda",
    }
    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.redis.host == "redis-host"
    assert s.redis.port == 6380
    assert s.redis.db == 2
    assert s.minio.bucket == "custom-bucket"
    assert s.minio.secure is True
    assert s.chirp.location == "europe-west2"
    assert s.chirp.gcs_bucket == "vodai-chirp-stg"
    assert s.chirp.language_code == "en-US"
    assert s.emotion_device == "cuda"


def test_load_settings_missing_required_exits() -> None:
    """Missing required env var causes SystemExit."""
    with mock.patch.dict(os.environ, {}, clear=True), pytest.raises(SystemExit):
        load_settings()
