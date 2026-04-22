"""Transcription use case.

Pipeline:

1. Voxtral is always called with its internal diarization disabled — its
   Japanese diarization is unreliable for gaming / overlapping-speech
   audio.
2. The resulting word-level ASR output (single-character segments for
   Japanese) is re-assembled into phrase-level subtitle segments via
   :func:`src.usecase.subtitle_assembly.assemble_subtitles`.
3. When ``diarize=True`` (default), speaker turns are obtained from
   pyannote-audio and merged into the phrase segments by max-overlap in
   :func:`src.usecase.speaker_merge.merge_speakers`.

The original char-level ASR segments are kept as ``words`` in
``transcript.json``.
"""

from __future__ import annotations

import logging
import time
from dataclasses import replace
from pathlib import Path

from src.domain.asr import TranscriptionResult, Word
from src.infra.voxtral import VoxtralClient
from src.usecase.speaker_merge import merge_speakers
from src.usecase.subtitle_assembly import AssemblyConfig, assemble_subtitles
from src.utils.io import write_json

logger = logging.getLogger(__name__)


def _with_assembled_segments(
    result: TranscriptionResult,
    config: AssemblyConfig,
) -> TranscriptionResult:
    """Replace char-level segments with assembled phrase segments.

    The original char-level segments are preserved as ``words`` so that
    downstream consumers keeping word-level timestamps still have them.
    """
    assembled = assemble_subtitles(result.segments, config=config)
    words_from_chars = [
        Word(start_ms=s.start_ms, end_ms=s.end_ms, text=s.text) for s in result.segments
    ]
    merged_words = result.words + words_from_chars if result.words else words_from_chars
    return replace(result, segments=assembled, words=merged_words)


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
    api_key: str = "",
    diarize: bool = True,
    huggingface_token: str = "",
    diarize_device: str = "cpu",
    context_bias: list[str] | None = None,
    assembly_config: AssemblyConfig | None = None,
) -> dict[str, str]:
    """Run transcription (+ optional diarization) and write JSON artifacts.

    Returns dict of artifact name -> file path (for pipeline metadata).
    """
    logger.info("transcription started: audio=%s diarize=%s", audio_path.name, diarize)
    started = time.perf_counter()

    client = VoxtralClient(api_key=api_key or None)
    result: TranscriptionResult = client.transcribe(
        audio_path=audio_path,
        diarize=False,  # Voxtral's built-in diarization is always off.
        context_bias=context_bias,
    )

    raw_segment_count = len(result.segments)
    result = _with_assembled_segments(result, assembly_config or AssemblyConfig())
    logger.info(
        "subtitle assembly: %d char segments -> %d phrase segments",
        raw_segment_count,
        len(result.segments),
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
