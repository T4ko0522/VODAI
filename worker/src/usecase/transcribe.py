"""Transcription use case: audio → Voxtral API → domain result → JSON files."""

from __future__ import annotations

from pathlib import Path

from src.domain.asr import TranscriptionResult
from src.infra.voxtral import VoxtralClient
from src.utils.io import write_json


def transcribe_audio(
    audio_path: Path,
    out_dir: Path,
    *,
    diarize: bool = True,
    context_bias: list[str] | None = None,
) -> dict[str, str]:
    """Run transcription and write results to JSON files.

    Returns dict of artifact name → file path (for pipeline metadata).
    """
    client = VoxtralClient()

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

    return artifacts
