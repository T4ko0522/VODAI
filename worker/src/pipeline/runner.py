"""Pipeline runner - orchestrates all phases."""

from __future__ import annotations

import shlex
import sys
import time
import traceback
from collections.abc import Callable
from pathlib import Path
from typing import Any

from src.audio.extract import detect_input_duration_ms, extract_audio
from src.audio.silence import detect_silence
from src.merge.events import build_events
from src.merge.pattern import build_pattern
from src.pipeline.types import MetaState, PhaseResult, RunnerConfig
from src.usecase.detect_emotion import detect_emotion
from src.usecase.transcribe import transcribe_audio
from src.utils.io import ensure_dir, write_json
from src.utils.time import generate_run_id, utc_now
from src.video.scenes import detect_shots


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
    started_at = time.perf_counter()
    started_at_utc = utc_now()
    artifacts = work()
    completed_at_utc = utc_now()

    phase = PhaseResult(
        name=phase_name,
        started_at_utc=started_at_utc,
        completed_at_utc=completed_at_utc,
        duration_ms=int((time.perf_counter() - started_at) * 1000),
        status="completed",
        parameters=parameters,
        artifacts=artifacts,
    )
    meta.phases.append(phase)
    meta.artifacts.update(artifacts)
    write_json(meta_path, meta.to_dict())
    return artifacts


def _write_error_log(
    logs_dir: Path,
    config: RunnerConfig,
    phase_name: str,
    exc: Exception,
) -> str:
    """Write error details to log file."""
    error_path = logs_dir / "error.log"
    reason = str(exc)

    if "MISTRAL_API_KEY" in reason:
        cause = "MISTRAL_API_KEY is not set"
    elif "not installed" in reason:
        cause = "required dependency is missing"
    elif "command not found" in reason:
        cause = "ffmpeg or ffprobe may not be installed or not in PATH"
    else:
        cause = "check phase logs for details"

    payload = "\n".join(
        [
            f"time_utc={utc_now()}",
            f"phase={phase_name}",
            f"input_file={config.input_file}",
            f"command={' '.join(shlex.quote(arg) for arg in sys.argv)}",
            f"estimated_cause={cause}",
            f"error={reason}",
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
        print(f"input file not found: {config.input_file}", file=sys.stderr)
        return 2
    config.input_file = input_resolved

    run_id = config.out_dir.name if config.out_dir.name else generate_run_id()
    meta, meta_path, logs_dir = _init_run(config=config, run_id=run_id)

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

        # Phase 2: Transcribe + Diarize (Voxtral API)
        current_phase_name = "phase2_transcript"
        _run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "backend": "voxtral",
                "model": "voxtral-mini-latest",
                "diarize": config.voxtral_diarize,
                "context_bias": config.voxtral_context_bias,
            },
            work=lambda: transcribe_audio(
                audio_path=config.out_dir / "audio.wav",
                out_dir=config.out_dir,
                diarize=config.voxtral_diarize,
                context_bias=config.voxtral_context_bias,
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
            parameters={"version": 1, "feature_keys": ["wpm", "silence_ratio", "avg_shot_len_ms"]},
            work=lambda: build_pattern(config, input_duration_ms),
        )

        meta.status = "completed"
        write_json(meta_path, meta.to_dict())
        print(f"completed: {meta_path}")
        return 0

    except Exception as exc:
        error_log = _write_error_log(
            logs_dir=logs_dir, config=config, phase_name=current_phase_name, exc=exc
        )
        meta.status = "failed"
        meta.error = {
            "phase": current_phase_name,
            "message": str(exc),
            "error_log": error_log,
            "occurred_at_utc": utc_now(),
        }
        write_json(meta_path, meta.to_dict())
        print(f"failed: {meta_path}", file=sys.stderr)
        return 1
