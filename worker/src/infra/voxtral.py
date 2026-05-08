"""Voxtral API client via Mistral AI."""

from __future__ import annotations

import logging
import os
import time
from pathlib import Path
from typing import Any, NoReturn

from mistralai.client import Mistral

from src.domain.asr import (
    Segment,
    Speaker,
    SpeakerTurn,
    TranscriptionResult,
    Word,
)
from src.errors import PermanentError, TransientError
from src.utils.retry import retry_on_transient

logger = logging.getLogger(__name__)

_MODEL = "voxtral-mini-latest"
_STEP = "voxtral_transcribe"
_DEFAULT_TIMEOUT_MS = 300_000  # 5 minutes

# HTTP status codes treated as transient.
_TRANSIENT_STATUS_CODES = {408, 429, 500, 502, 503, 504}


class VoxtralClient:
    """Wrapper around Mistral AI's Voxtral transcription API."""

    def __init__(
        self,
        api_key: str | None = None,
        timeout_ms: int = _DEFAULT_TIMEOUT_MS,
        model: str = _MODEL,
    ) -> None:
        key = api_key or os.environ.get("MISTRAL_API_KEY")
        if not key:
            raise PermanentError(
                "MISTRAL_API_KEY is required. "
                "Set it as an environment variable or pass it explicitly.",
                step=_STEP,
            )
        self._client = Mistral(api_key=key, timeout_ms=timeout_ms)
        self._model = model

    def transcribe(
        self,
        audio_path: Path,
        *,
        diarize: bool = True,
        timestamp_granularity: str | None = None,
        context_bias: list[str] | None = None,
    ) -> TranscriptionResult:
        """Transcribe audio file via Voxtral API with automatic retry.

        Voxtral API constraint: when ``diarize=True``, ``timestamp_granularity``
        must be ``"segment"``. Passing ``"word"`` together with diarization is
        rejected by the server (HTTP 422). When ``timestamp_granularity`` is
        ``None`` the granularity is derived from ``diarize`` to honor that
        constraint without forcing the caller to know it.
        """
        if timestamp_granularity is None:
            timestamp_granularity = "segment" if diarize else "word"
        elif diarize and timestamp_granularity != "segment":
            raise PermanentError(
                "Voxtral requires timestamp_granularity='segment' when diarize=True; "
                f"got {timestamp_granularity!r}",
                step=_STEP,
            )

        kwargs: dict[str, Any] = {
            "model": self._model,
            "diarize": diarize,
            "timestamp_granularities": [timestamp_granularity],
        }
        if context_bias:
            kwargs["context_bias"] = ",".join(context_bias)

        def _call() -> TranscriptionResult:
            started = time.perf_counter()
            try:
                with open(audio_path, "rb") as f:
                    response = self._client.audio.transcriptions.complete(
                        file={"content": f, "file_name": audio_path.name},
                        **kwargs,
                    )
            except Exception as exc:
                _classify_and_raise(exc)

            elapsed_ms = int((time.perf_counter() - started) * 1000)
            logger.info(
                "voxtral transcription completed: duration_ms=%d audio=%s",
                elapsed_ms,
                audio_path.name,
            )
            return _to_domain(response, default_model=self._model)

        return retry_on_transient(_call, step=_STEP)


def _classify_and_raise(exc: Exception) -> NoReturn:
    """Classify a Mistral SDK exception as transient or permanent, then raise."""
    msg = str(exc)

    # SDKError with HTTP status code
    status_code = getattr(exc, "status_code", None)
    if status_code is not None and int(status_code) in _TRANSIENT_STATUS_CODES:
        raise TransientError(msg, step=_STEP) from exc

    # Connection / timeout errors
    if isinstance(exc, (TimeoutError, ConnectionError, OSError)):
        raise TransientError(msg, step=_STEP) from exc

    # Authentication / permission errors (401, 403)
    if status_code is not None and int(status_code) in {401, 403}:
        raise PermanentError(msg, step=_STEP) from exc

    # Unrecognised SDK errors with transient-like messages
    lower = msg.lower()
    if any(keyword in lower for keyword in ("timeout", "connection", "rate limit")):
        raise TransientError(msg, step=_STEP) from exc

    # Default: treat unknown SDK errors as permanent to avoid infinite retry loops.
    raise PermanentError(msg, step=_STEP) from exc


def _to_domain(response: Any, default_model: str = _MODEL) -> TranscriptionResult:
    """Convert Voxtral API response to domain TranscriptionResult.

    ``response`` は ``mistralai`` SDK が返すレスポンスオブジェクトだが、
    SDK 側は型を公開していない（pydantic モデルが内部実装に依存）ため、
    Protocol を切ると vendor バージョン更新で簡単に壊れる。境界レイヤー
    として Any を許容し、`getattr` で必要なフィールドだけを引き出す
    （domain 型 ``TranscriptionResult`` に詰め直す時点で型は閉じる）。
    """
    text = getattr(response, "text", "") or ""
    language = getattr(response, "language", None)
    model = getattr(response, "model", default_model) or default_model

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
