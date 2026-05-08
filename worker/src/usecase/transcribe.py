"""Transcription use case - dispatches to the selected ASR backend.

Two ASR backends are supported and selected per-run via ``asr_backend``:

- ``"voxtral"``: Mistral Voxtral API. Voxtral is always called with its
  internal diarization disabled because its Japanese diarization is
  unreliable for gaming / overlapping-speech audio. The resulting
  word-level ASR output (single-character segments for Japanese) is
  re-assembled into phrase-level subtitle segments via
  :func:`src.usecase.subtitle_assembly.assemble_subtitles`.
- ``"chirp"``: Google Cloud Speech-to-Text v2 (Chirp 3). Chirp returns
  sentence-level segments natively with word-level timestamps, so the
  char→phrase subtitle assembly step is skipped.

When ``diarize=True`` (default), speaker turns are obtained from
pyannote-audio and merged into the phrase segments by max-overlap in
:func:`src.usecase.speaker_merge.merge_speakers`. This applies regardless
of which ASR backend was used.
"""

from __future__ import annotations

import logging
import time
from dataclasses import replace
from pathlib import Path

from src.domain.asr import TranscriptionResult, Word
from src.errors import PermanentError
from src.infra.chirp import ChirpClient
from src.infra.voxtral import VoxtralClient
from src.pipeline.types import ASRBackend
from src.usecase.speaker_merge import merge_speakers
from src.usecase.subtitle_assembly import AssemblyConfig, assemble_subtitles
from src.utils.io import write_json

logger = logging.getLogger(__name__)

_STEP = "transcribe"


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


def _run_voxtral(
    audio_path: Path,
    *,
    api_key: str | None,
    context_bias: list[str] | None,
    assembly_config: AssemblyConfig,
) -> TranscriptionResult:
    """ASR via Voxtral, then char→phrase subtitle assembly.

    ``api_key=None`` のときは VoxtralClient 側が ``MISTRAL_API_KEY`` 環境変数を
    使う。空文字を渡すと "実 key" として扱われてしまうため、呼び出し側で
    空文字を None に正規化してから渡すこと。
    """
    client = VoxtralClient(api_key=api_key)
    result = client.transcribe(
        audio_path=audio_path,
        diarize=False,  # Voxtral's built-in diarization is always off.
        context_bias=context_bias,
    )

    raw_segment_count = len(result.segments)
    result = _with_assembled_segments(result, assembly_config)
    logger.info(
        "subtitle assembly: %d char segments -> %d phrase segments",
        raw_segment_count,
        len(result.segments),
    )
    return result


def _run_chirp(
    audio_path: Path,
    *,
    project_id: str,
    location: str,
    model: str,
    language: str,
    gcs_bucket: str,
    context_bias: list[str] | None,
) -> TranscriptionResult:
    """ASR via Google Cloud Speech-to-Text v2 (Chirp 3).

    Chirp emits sentence-level segments with word-level timestamps, so
    the Voxtral-style char→phrase assembly step is skipped.
    """
    client = ChirpClient(
        project_id=project_id,
        location=location,
        model=model,
        language_code=language,
        gcs_bucket=gcs_bucket,
    )
    return client.transcribe(audio_path=audio_path, context_bias=context_bias)


def transcribe_audio(
    audio_path: Path,
    out_dir: Path,
    *,
    asr_backend: ASRBackend = "chirp",
    voxtral_api_key: str = "",
    chirp_project_id: str = "",
    chirp_location: str = "asia-south1",
    chirp_model: str = "chirp_3",
    chirp_language: str = "ja-JP",
    chirp_gcs_bucket: str = "",
    context_bias: list[str] | None = None,
    diarize: bool = True,
    huggingface_token: str = "",
    diarize_device: str = "cpu",
    assembly_config: AssemblyConfig | None = None,
) -> dict[str, str]:
    """Run transcription (+ optional diarization) and write JSON artifacts.

    Returns dict of artifact name -> file path (for pipeline metadata).
    """
    logger.info(
        "transcription started: audio=%s backend=%s diarize=%s",
        audio_path.name,
        asr_backend,
        diarize,
    )
    started = time.perf_counter()

    if asr_backend == "voxtral":
        result = _run_voxtral(
            audio_path,
            # 空文字は API key 未設定とみなして None に正規化する。
            api_key=voxtral_api_key or None,
            context_bias=context_bias,
            assembly_config=assembly_config or AssemblyConfig(),
        )
    elif asr_backend == "chirp":
        result = _run_chirp(
            audio_path,
            project_id=chirp_project_id,
            location=chirp_location,
            model=chirp_model,
            language=chirp_language,
            gcs_bucket=chirp_gcs_bucket,
            context_bias=context_bias,
        )
    else:
        raise PermanentError(f"unsupported asr_backend: {asr_backend!r}", step=_STEP)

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
        "transcription completed: backend=%s segments=%d speakers=%d duration_ms=%d",
        asr_backend,
        len(result.segments),
        len(result.speakers),
        elapsed_ms,
    )
    return artifacts
