"""Transcription use case.

Pipeline:

1. Google Cloud Speech-to-Text v2 (Chirp 3) is called with its own
   speaker diarization disabled — pyannote handles diarization downstream.
2. Chirp returns phrase-level segments with word-level timestamps, so
   the char-level ``subtitle_assembly`` step used for Voxtral is no
   longer applied here.
3. When ``diarize=True`` (default), speaker turns are obtained from
   pyannote-audio and merged into the phrase segments by max-overlap in
   :func:`src.usecase.speaker_merge.merge_speakers`.
"""

from __future__ import annotations

import logging
import time
from dataclasses import replace
from pathlib import Path

from src.domain.asr import TranscriptionResult
from src.infra.chirp import ChirpClient
from src.usecase.speaker_merge import merge_speakers
from src.utils.io import write_json

logger = logging.getLogger(__name__)


def _apply_diarization(
    result: TranscriptionResult,
    audio_path: Path,
    huggingface_token: str,
    device: str,
) -> TranscriptionResult:
    """Run pyannote diarization and merge speaker IDs into segments."""
    # Imported lazily to avoid loading pyannote / torchaudio in code paths
    # that don't need it (e.g. diarize=False, unit tests).
    from src.infra.pyannote_diarize import PyannoteDiarizer

    diarizer = PyannoteDiarizer(hf_token=huggingface_token, device=device)
    turns = diarizer.diarize(audio_path)
    if not turns:
        logger.warning("pyannote returned no turns; speaker_id will remain None")
        return result

    segments, speakers = merge_speakers(result.segments, turns)
    return replace(result, segments=segments, speakers=speakers)


def transcribe_audio(
    audio_path: Path,
    out_dir: Path,
    *,
    chirp_project_id: str,
    chirp_location: str = "asia-south1",
    chirp_model: str = "chirp_3",
    chirp_gcs_bucket: str = "",
    chirp_language_code: str = "ja-JP",
    diarize: bool = True,
    huggingface_token: str = "",
    diarize_device: str = "cpu",
    context_bias: list[str] | None = None,
) -> dict[str, str]:
    """Run transcription (+ optional diarization) and write JSON artifacts.

    Returns dict of artifact name -> file path (for pipeline metadata).
    """
    logger.info("transcription started: audio=%s diarize=%s", audio_path.name, diarize)
    started = time.perf_counter()

    client = ChirpClient(
        project_id=chirp_project_id,
        location=chirp_location,
        model=chirp_model,
        language_code=chirp_language_code,
        gcs_bucket=chirp_gcs_bucket,
    )
    result: TranscriptionResult = client.transcribe(
        audio_path=audio_path,
        context_bias=context_bias,
    )

    logger.info(
        "chirp transcription: segments=%d words=%d",
        len(result.segments),
        len(result.words),
    )

    if diarize:
        result = _apply_diarization(
            result,
            audio_path=audio_path,
            huggingface_token=huggingface_token,
            device=diarize_device,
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
