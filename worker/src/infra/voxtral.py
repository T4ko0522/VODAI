"""Voxtral API client via Mistral AI."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from mistralai import Mistral  # ty: ignore[unresolved-import]

from src.domain.asr import (
    Segment,
    Speaker,
    SpeakerTurn,
    TranscriptionResult,
    Word,
)

_MODEL = "voxtral-mini-latest"


class VoxtralClient:
    """Wrapper around Mistral AI's Voxtral transcription API."""

    def __init__(self, api_key: str | None = None) -> None:
        key = api_key or os.environ.get("MISTRAL_API_KEY")
        if not key:
            raise ValueError(
                "MISTRAL_API_KEY is required. "
                "Set it as an environment variable or pass it explicitly."
            )
        self._client = Mistral(api_key=key)

    def transcribe(
        self,
        audio_path: Path,
        *,
        diarize: bool = True,
        timestamp_granularity: str = "word",
        context_bias: list[str] | None = None,
    ) -> TranscriptionResult:
        """Transcribe audio file via Voxtral API.

        NOTE: timestamp_granularities and language cannot be used together.
        We use timestamps and rely on auto-detection for language.
        """
        kwargs: dict[str, Any] = {
            "model": _MODEL,
            "diarize": diarize,
            "timestamp_granularities": [timestamp_granularity],
        }
        if context_bias:
            kwargs["context_bias"] = ",".join(context_bias)

        with open(audio_path, "rb") as f:
            kwargs["file"] = {"content": f, "file_name": audio_path.name}
            response = self._client.audio.transcriptions.complete(**kwargs)

        return _to_domain(response)


def _to_domain(response: Any) -> TranscriptionResult:
    """Convert Voxtral API response to domain TranscriptionResult."""
    text = getattr(response, "text", "") or ""
    language = getattr(response, "language", None)
    model = getattr(response, "model", _MODEL) or _MODEL

    usage = getattr(response, "usage", None)
    audio_duration_sec = 0.0
    if usage is not None:
        audio_duration_sec = float(getattr(usage, "prompt_audio_seconds", 0.0) or 0.0)

    raw_segments = getattr(response, "segments", None) or []

    segments: list[Segment] = []
    words: list[Word] = []
    speaker_turns: dict[str, list[SpeakerTurn]] = {}

    for raw_seg in raw_segments:
        start_sec = float(getattr(raw_seg, "start", 0.0) or 0.0)
        end_sec = float(getattr(raw_seg, "end", 0.0) or 0.0)
        seg_text = str(getattr(raw_seg, "text", "") or "").strip()
        speaker_id = getattr(raw_seg, "speaker", None)

        start_ms = int(start_sec * 1000)
        end_ms = int(end_sec * 1000)
        if start_ms > end_ms:
            end_ms = start_ms

        segments.append(
            Segment(
                start_ms=start_ms,
                end_ms=end_ms,
                text=seg_text,
                speaker_id=speaker_id,
            )
        )

        if speaker_id is not None:
            speaker_turns.setdefault(speaker_id, []).append(
                SpeakerTurn(start_ms=start_ms, end_ms=end_ms)
            )

        raw_words = getattr(raw_seg, "words", None) or []
        for raw_word in raw_words:
            w_start = float(getattr(raw_word, "start", 0.0) or 0.0)
            w_end = float(getattr(raw_word, "end", 0.0) or 0.0)
            w_text = str(getattr(raw_word, "word", "") or getattr(raw_word, "text", "") or "")
            w_conf = getattr(raw_word, "confidence", None)

            w_start_ms = int(w_start * 1000)
            w_end_ms = int(w_end * 1000)
            if w_start_ms > w_end_ms:
                w_end_ms = w_start_ms

            words.append(
                Word(
                    start_ms=w_start_ms,
                    end_ms=w_end_ms,
                    text=w_text,
                    confidence=float(w_conf) if w_conf is not None else None,
                )
            )

    speakers = [Speaker(speaker_id=sid, turns=turns) for sid, turns in speaker_turns.items()]

    return TranscriptionResult(
        text=text,
        language=language,
        segments=segments,
        words=words,
        speakers=speakers,
        audio_duration_sec=audio_duration_sec,
        model=model,
    )
