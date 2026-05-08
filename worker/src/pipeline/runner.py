"""Pipeline runner - orchestrates all phases."""

from __future__ import annotations

import logging
import shlex
import sys
import time
import traceback
from collections.abc import Callable
from pathlib import Path
from typing import Any

from src.audio.extract import detect_input_duration_ms, extract_audio
from src.audio.silence import detect_silence
from src.errors import PermanentError, TransientError, WorkerError
from src.merge.events import build_events
from src.merge.pattern import build_pattern
from src.pipeline.types import MetaState, PhaseResult, RunnerConfig
from src.usecase.detect_emotion import detect_emotion
from src.usecase.detect_highlights import (
    ALGORITHM_NAME as HIGHLIGHT_ALGORITHM_NAME,
)
from src.usecase.detect_highlights import (
    DEFAULT_MERGE_GAP_MS,
    DEFAULT_MIN_DURATION_MS,
    DEFAULT_THRESHOLD_Z,
    DEFAULT_VOLUME_THRESHOLD_Z,
    detect_highlights,
)
from src.usecase.transcribe import transcribe_audio
from src.utils.io import ensure_dir, write_json
from src.utils.time import generate_run_id, utc_now
from src.video.scenes import detect_shots

logger = logging.getLogger(__name__)


def _init_run(config: RunnerConfig, run_id: str) -> tuple[MetaState, Path, Path]:
    """Initialize run directory and metadata."""
    ensure_dir(config.out_dir)
    logs_dir = config.out_dir / "logs"
    ensure_dir(logs_dir)

    placeholder_json = {
        "transcript.json": {"segments": [], "words": []},
        "emotion.json": {"model": "", "segments": []},
        "shots.json": {"shots": [], "cut_points_ms": []},
        "silence.json": {"silences": []},
        "events.json": {"events": []},
        "pattern.json": {"pattern_id": "", "version": 1, "features": {}, "events": []},
        "highlights.json": {
            "algorithm": "",
            "parameters": {},
            "stats": {},
            "highlights": [],
        },
    }
    for file_name, payload in placeholder_json.items():
        write_json(config.out_dir / file_name, payload)

    meta = MetaState(
        run_id=run_id,
        created_at_utc=utc_now(),
        input_file=str(config.input_file),
        command=" ".join(shlex.quote(arg) for arg in sys.argv),
    )

    meta.artifacts.update(
        {
            "meta": str(config.out_dir / "meta.json"),
            "audio": str(config.out_dir / "audio.wav"),
            "transcript": str(config.out_dir / "transcript.json"),
            "emotion": str(config.out_dir / "emotion.json"),
            "shots": str(config.out_dir / "shots.json"),
            "silence": str(config.out_dir / "silence.json"),
            "events": str(config.out_dir / "events.json"),
            "pattern": str(config.out_dir / "pattern.json"),
            "highlights": str(config.out_dir / "highlights.json"),
        }
    )

    meta_path = config.out_dir / "meta.json"
    write_json(meta_path, meta.to_dict())
    return meta, meta_path, logs_dir


def _run_phase(
    meta: MetaState,
    meta_path: Path,
    phase_name: str,
    parameters: dict[str, Any],
    work: Callable[[], dict[str, str]],
) -> dict[str, str]:
    """Execute a single phase and update metadata."""
    logger.info("phase started: %s", phase_name)
    started_at = time.perf_counter()
    started_at_utc = utc_now()
    artifacts = work()
    completed_at_utc = utc_now()

    duration_ms = int((time.perf_counter() - started_at) * 1000)
    phase = PhaseResult(
        name=phase_name,
        started_at_utc=started_at_utc,
        completed_at_utc=completed_at_utc,
        duration_ms=duration_ms,
        status="completed",
        parameters=parameters,
        artifacts=artifacts,
    )
    meta.phases.append(phase)
    meta.artifacts.update(artifacts)
    write_json(meta_path, meta.to_dict())

    logger.info("phase completed: %s duration_ms=%d", phase_name, duration_ms)
    return artifacts


def _write_error_log(
    logs_dir: Path,
    config: RunnerConfig,
    phase_name: str,
    exc: Exception,
) -> str:
    """Write error details to log file."""
    error_path = logs_dir / "error.log"

    if isinstance(exc, TransientError):
        error_category = "transient"
    elif isinstance(exc, PermanentError):
        error_category = "permanent"
    else:
        error_category = "unknown"

    payload = "\n".join(
        [
            f"time_utc={utc_now()}",
            f"phase={phase_name}",
            f"category={error_category}",
            f"input_file={config.input_file}",
            f"command={' '.join(shlex.quote(arg) for arg in sys.argv)}",
            f"error={exc}",
            "traceback:",
            traceback.format_exc(),
        ]
    )
    error_path.write_text(payload, encoding="utf-8")
    return str(error_path)


def run_pipeline(config: RunnerConfig) -> int:
    """Execute the full pipeline."""
    input_resolved = config.input_file.resolve()
    if not input_resolved.exists() or not input_resolved.is_file():
        logger.error("input file not found: %s", config.input_file)
        return 2
    config.input_file = input_resolved

    run_id = config.out_dir.name if config.out_dir.name else generate_run_id()
    meta, meta_path, logs_dir = _init_run(config=config, run_id=run_id)

    logger.info("pipeline started: run_id=%s input=%s", run_id, input_resolved.name)
    pipeline_started = time.perf_counter()

    input_duration_ms = detect_input_duration_ms(config.input_file, logs_dir)

    current_phase_name = "unknown"

    try:
        # Phase 1: Extract audio
        current_phase_name = "phase1_extract_audio"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"format": "wav", "sample_rate": 16000, "channels": 1},
            work=lambda: extract_audio(config, logs_dir),
        )

        # Phase 2: Transcribe (Voxtral or Chirp 3) + Diarize (pyannote)
        asr_model = (
            config.chirp_model if config.asr_backend == "chirp" else "voxtral-mini-latest"
        )
        current_phase_name = "phase2_transcript"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "asr_backend": config.asr_backend,
                "asr_model": asr_model,
                "diarize": config.diarize,
                "diarize_backend": "pyannote" if config.diarize else None,
                "context_bias": config.asr_context_bias,
            },
            work=lambda: transcribe_audio(
                audio_path=config.out_dir / "audio.wav",
                out_dir=config.out_dir,
                asr_backend=config.asr_backend,
                voxtral_api_key=config.mistral_api_key,
                chirp_project_id=config.gcp_project_id,
                chirp_location=config.chirp_location,
                chirp_model=config.chirp_model,
                chirp_language=config.chirp_language,
                chirp_gcs_bucket=config.chirp_gcs_bucket,
                context_bias=config.asr_context_bias,
                diarize=config.diarize,
                huggingface_token=config.huggingface_token,
                diarize_device=config.diarize_device or config.emotion_device,
            ),
        )

        # Phase 3: Emotion detection
        current_phase_name = "phase3_emotion"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "model": config.emotion_model,
                "device": config.emotion_device,
            },
            work=lambda: detect_emotion(
                audio_path=config.out_dir / "audio.wav",
                out_dir=config.out_dir,
                model_name=config.emotion_model,
                device=config.emotion_device,
            ),
        )

        # Phase 4: Scene detection
        current_phase_name = "phase4_shots"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"detector": "content", "threshold": config.scene_threshold},
            work=lambda: detect_shots(config, input_duration_ms),
        )

        # Phase 5: Silence detection
        current_phase_name = "phase5_silence"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "db_threshold": config.silence_db,
                "min_duration_sec": config.silence_min_duration_sec,
            },
            work=lambda: detect_silence(config, logs_dir),
        )

        # Phase 6: Build events
        current_phase_name = "phase6_events"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"rules": ["trim_silence", "sfx"], "deterministic": True},
            work=lambda: build_events(config),
        )

        # Phase 7: Build pattern
        current_phase_name = "phase7_pattern"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"version": 1, "feature_keys": ["silence_ratio", "avg_shot_len_ms"]},
            work=lambda: build_pattern(config, input_duration_ms),
        )

        # Phase 8: Detect highlights (arousal / volume z-score over emotion segments)
        current_phase_name = "phase8_highlights"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "algorithm": HIGHLIGHT_ALGORITHM_NAME,
                "threshold_z": DEFAULT_THRESHOLD_Z,
                "volume_threshold_z": DEFAULT_VOLUME_THRESHOLD_Z,
                "min_duration_ms": DEFAULT_MIN_DURATION_MS,
                "merge_gap_ms": DEFAULT_MERGE_GAP_MS,
            },
            work=lambda: detect_highlights(
                emotion_path=config.out_dir / "emotion.json",
                out_dir=config.out_dir,
            ),
        )

        meta.status = "completed"
        write_json(meta_path, meta.to_dict())

        total_ms = int((time.perf_counter() - pipeline_started) * 1000)
        logger.info("pipeline completed: run_id=%s total_duration_ms=%d", run_id, total_ms)
        return 0

    except WorkerError as exc:
        error_log = _write_error_log(
            logs_dir=logs_dir, config=config, phase_name=current_phase_name, exc=exc
        )
        meta.status = "failed"
        error_category = "transient" if isinstance(exc, TransientError) else "permanent"
        meta.error = {
            "phase": current_phase_name,
            "category": error_category,
            "message": str(exc),
            "error_log": error_log,
            "occurred_at_utc": utc_now(),
        }
        write_json(meta_path, meta.to_dict())
        logger.error(
            "pipeline failed: run_id=%s phase=%s category=%s error=%s",
            run_id,
            current_phase_name,
            error_category,
            exc,
        )
        return 1

    except Exception as exc:
        error_log = _write_error_log(
            logs_dir=logs_dir, config=config, phase_name=current_phase_name, exc=exc
        )
        meta.status = "failed"
        meta.error = {
            "phase": current_phase_name,
            "category": "unknown",
            "message": str(exc),
            "error_log": error_log,
            "occurred_at_utc": utc_now(),
        }
        write_json(meta_path, meta.to_dict())
        logger.exception(
            "pipeline failed (unexpected): run_id=%s phase=%s",
            run_id,
            current_phase_name,
        )
        return 1
