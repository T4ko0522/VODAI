"""Tests for src.settings."""

from __future__ import annotations

import json
import os
from pathlib import Path
from unittest import mock

import pytest

from src.infra.emotion import DEFAULT_EMOTION_MODEL
from src.settings import load_settings


def _base_env_chirp() -> dict[str, str]:
    """Minimal valid environment for the default (chirp) ASR backend."""
    return {
        "REDIS_PASSWORD": "testpass",
        "MINIO_ENDPOINT": "localhost:9000",
        "MINIO_ACCESS_KEY": "minioadmin",
        "MINIO_SECRET_KEY": "minioadmin",
        "GCP_PROJECT_ID": "test-project",
        "HF_TOKEN": "hf-test-token",
    }


def _base_env_voxtral() -> dict[str, str]:
    """Minimal valid environment when ASR_BACKEND=voxtral."""
    return {
        "REDIS_PASSWORD": "testpass",
        "MINIO_ENDPOINT": "localhost:9000",
        "MINIO_ACCESS_KEY": "minioadmin",
        "MINIO_SECRET_KEY": "minioadmin",
        "MISTRAL_API_KEY": "test-key",
        "HF_TOKEN": "hf-test-token",
        "ASR_BACKEND": "voxtral",
    }


def test_load_settings_defaults_chirp() -> None:
    """Default ASR backend is chirp; MISTRAL_API_KEY is not required."""
    with mock.patch.dict(os.environ, _base_env_chirp(), clear=True):
        s = load_settings()

    assert s.redis.host == "localhost"
    assert s.redis.port == 6379
    assert s.redis.password == "testpass"
    assert s.redis.db == 0
    assert s.minio.bucket == "vodai"
    assert s.minio.secure is False
    assert s.asr_backend == "chirp"
    assert s.mistral_api_key == ""
    assert s.chirp.project_id == "test-project"
    assert s.chirp.location == "asia-south1"
    assert s.chirp.model == "chirp_3"
    assert s.chirp.language == "ja-JP"
    assert s.chirp.gcs_bucket == ""
    assert s.huggingface_token == "hf-test-token"
    assert s.enable_diarization is True
    assert s.emotion_model == DEFAULT_EMOTION_MODEL
    assert s.emotion_device == "cpu"


def test_load_settings_voxtral_backend() -> None:
    """ASR_BACKEND=voxtral requires MISTRAL_API_KEY; GCP_PROJECT_ID is optional."""
    with mock.patch.dict(os.environ, _base_env_voxtral(), clear=True):
        s = load_settings()

    assert s.asr_backend == "voxtral"
    assert s.mistral_api_key == "test-key"
    assert s.chirp.project_id == ""


def test_load_settings_custom_values() -> None:
    """Custom values override defaults."""
    env = {
        **_base_env_chirp(),
        "REDIS_HOST": "redis-host",
        "REDIS_PORT": "6380",
        "REDIS_DB": "2",
        "MINIO_BUCKET": "custom-bucket",
        "MINIO_SECURE": "true",
        "EMOTION_DEVICE": "cuda",
        "CHIRP_LOCATION": "us-central1",
        "CHIRP_MODEL": "chirp_2",
        "CHIRP_LANGUAGE": "en-US",
        "CHIRP_GCS_BUCKET": "vodai-chirp-staging",
    }
    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.redis.host == "redis-host"
    assert s.redis.port == 6380
    assert s.redis.db == 2
    assert s.minio.bucket == "custom-bucket"
    assert s.minio.secure is True
    assert s.emotion_device == "cuda"
    assert s.chirp.location == "us-central1"
    assert s.chirp.model == "chirp_2"
    assert s.chirp.language == "en-US"
    assert s.chirp.gcs_bucket == "vodai-chirp-staging"


def test_load_settings_chirp_missing_project_id_exits() -> None:
    """Chirp backend without GCP_PROJECT_ID and no credentials JSON exits."""
    env = {k: v for k, v in _base_env_chirp().items() if k != "GCP_PROJECT_ID"}
    with mock.patch.dict(os.environ, env, clear=True), pytest.raises(SystemExit):
        load_settings()


def test_load_settings_chirp_falls_back_to_credentials_json(tmp_path: Path) -> None:
    """When GCP_PROJECT_ID is unset, project_id is read from the SA JSON."""
    creds = tmp_path / "sa.json"
    creds.write_text(
        json.dumps({"type": "service_account", "project_id": "from-json-project"}),
        encoding="utf-8",
    )
    env = {k: v for k, v in _base_env_chirp().items() if k != "GCP_PROJECT_ID"}
    env["GOOGLE_APPLICATION_CREDENTIALS"] = str(creds)

    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.chirp.project_id == "from-json-project"


def test_load_settings_chirp_env_overrides_credentials_json(tmp_path: Path) -> None:
    """GCP_PROJECT_ID env always wins over the SA JSON's project_id."""
    creds = tmp_path / "sa.json"
    creds.write_text(json.dumps({"project_id": "from-json"}), encoding="utf-8")
    env = {
        **_base_env_chirp(),
        "GCP_PROJECT_ID": "from-env",
        "GOOGLE_APPLICATION_CREDENTIALS": str(creds),
    }

    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.chirp.project_id == "from-env"


def test_load_settings_voxtral_missing_api_key_exits() -> None:
    """Voxtral backend without MISTRAL_API_KEY exits."""
    env = {k: v for k, v in _base_env_voxtral().items() if k != "MISTRAL_API_KEY"}
    with mock.patch.dict(os.environ, env, clear=True), pytest.raises(SystemExit):
        load_settings()


def test_load_settings_invalid_backend_exits() -> None:
    """Unknown ASR_BACKEND values are rejected at load time."""
    env = {**_base_env_chirp(), "ASR_BACKEND": "whisper"}
    with mock.patch.dict(os.environ, env, clear=True), pytest.raises(SystemExit):
        load_settings()


def test_load_settings_missing_required_exits() -> None:
    """Missing required base env var causes SystemExit."""
    with mock.patch.dict(os.environ, {}, clear=True), pytest.raises(SystemExit):
        load_settings()


def test_load_settings_missing_hf_token_disables_diarization() -> None:
    """HF_TOKEN unset is allowed; diarization is force-disabled."""
    env = {k: v for k, v in _base_env_chirp().items() if k != "HF_TOKEN"}
    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.huggingface_token == ""
    assert s.enable_diarization is False


def test_load_settings_empty_hf_token_disables_diarization() -> None:
    """HF_TOKEN set to empty/whitespace is treated as missing."""
    env = {**_base_env_chirp(), "HF_TOKEN": "   "}
    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.huggingface_token == ""
    assert s.enable_diarization is False


def test_load_settings_enable_diarization_false_overrides_token() -> None:
    """ENABLE_DIARIZATION=false disables diarization even when HF_TOKEN is set."""
    env = {**_base_env_chirp(), "ENABLE_DIARIZATION": "false"}
    with mock.patch.dict(os.environ, env, clear=True):
        s = load_settings()

    assert s.huggingface_token == "hf-test-token"
    assert s.enable_diarization is False


def test_load_settings_enable_diarization_accepts_truthy_variants() -> None:
    """Default ENABLE_DIARIZATION (unset) and explicit truthy values both enable."""
    for value in ("true", "True", "1", "yes"):
        env = {**_base_env_chirp(), "ENABLE_DIARIZATION": value}
        with mock.patch.dict(os.environ, env, clear=True):
            s = load_settings()
        assert s.enable_diarization is True, f"value={value!r}"
