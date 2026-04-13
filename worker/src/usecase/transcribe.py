"""Transcription use case: audio -> Voxtral API -> domain result -> JSON files."""

from __future__ import annotations

import logging
import time
from pathlib import Path

from src.domain.asr import TranscriptionResult
from src.infra.voxtral import VoxtralClient
from src.utils.io import write_json

logger = logging.getLogger(__name__)


def transcribe_audio(
    audio_path: Path,
    out_dir: Path,
    *,
    api_key: str = "",
    diarize: bool = True,
    context_bias: list[str] | None = None,
) -> dict[str, str]:
    """Run transcription and write results to JSON files.

    Returns dict of artifact name -> file path (for pipeline metadata).
    """
    logger.info("transcription started: audio=%s diarize=%s", audio_path.name, diarize)
    started = time.perf_counter()

    client = VoxtralClient(api_key=api_key or None)
    result: TranscriptionResult = client.transcribe(
        audio_path=audio_path,
        diarize=diarize,
        context_bias=context_bias,
    )

    transcript_path = out_dir / "transcript.json"
    write_json(transcript_path, result.to_transcript_dict())
    artifacts: dict[str, str] = {"transcript": str(transcript_path)}

    if result.speakers:
        speakers_path = out_dir / "speakers.json"
        write_json(speakers_path, result.to_speakers_dict())
        artifacts["speakers"] = str(speakers_path)

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    logger.info(
        "transcription completed: segments=%d speakers=%d duration_ms=%d",
        len(result.segments),
        len(result.speakers),
        elapsed_ms,
    )
    return artifacts
