"""Google Cloud Speech-to-Text v2 (Chirp 3) client.

Synchronous ``Recognize`` endpoint only. Max ~1 minute of inline audio;
longer audio must use ``BatchRecognize`` (not implemented here — would
require GCS input/output).
"""

from __future__ import annotations

import json
import logging
import os
import time
from pathlib import Path
from typing import Any

from google.api_core.exceptions import (
    DeadlineExceeded,
    GoogleAPICallError,
    ResourceExhausted,
    ServiceUnavailable,
)
from google.cloud.speech_v2 import SpeechClient
from google.cloud.speech_v2.types import (
    AutoDetectDecodingConfig,
    RecognitionConfig,
    RecognitionFeatures,
    RecognizeRequest,
)
from google.oauth2 import service_account

from src.domain.asr import (
    Segment,
    Speaker,
    TranscriptionResult,
    Word,
)
from src.errors import PermanentError, TransientError
from src.utils.retry import retry_on_transient

logger = logging.getLogger(__name__)

_STEP = "chirp_transcribe"
_DEFAULT_MODEL = "chirp_3"
_DEFAULT_LANGUAGE = "ja-JP"
_DEFAULT_LOCATION = "asia-southeast1"

# Subtitle chunking parameters for Chirp word output.
_PHRASE_GAP_MS = 500  # split when inter-word silence exceeds this.
_PHRASE_MAX_MS = 4000  # hard cap on a single subtitle phrase span.


class ChirpClient:
    """Wrapper around Google Cloud Speech-to-Text v2 (Chirp 3)."""

    def __init__(
        self,
        *,
        project_id: str | None = None,
        location: str | None = None,
        model: str = _DEFAULT_MODEL,
        language_code: str = _DEFAULT_LANGUAGE,
        credentials_path: str | None = None,
    ) -> None:
        creds_path = credentials_path or os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
        if creds_path:
            creds = service_account.Credentials.from_service_account_file(creds_path)
        else:
            creds = None

        self._project = (
            project_id
            or os.environ.get("GOOGLE_CLOUD_PROJECT")
            or _project_from_sa_json(creds_path)
        )
        if not self._project:
            raise PermanentError(
                "GOOGLE_CLOUD_PROJECT not set and could not be inferred from SA JSON.",
                step=_STEP,
            )

        self._location = location or os.environ.get("GOOGLE_CLOUD_LOCATION", _DEFAULT_LOCATION)
        self._model = model
        self._language = language_code

        api_endpoint = (
            "speech.googleapis.com"
            if self._location == "global"
            else f"{self._location}-speech.googleapis.com"
        )
        self._client = SpeechClient(
            credentials=creds,
            client_options={"api_endpoint": api_endpoint},
        )
        self._recognizer = f"projects/{self._project}/locations/{self._location}/recognizers/_"

    def transcribe(self, audio_path: Path) -> TranscriptionResult:
        """Transcribe a short audio file (<=1 minute) synchronously."""
        audio_bytes = audio_path.read_bytes()

        config = RecognitionConfig(
            auto_decoding_config=AutoDetectDecodingConfig(),
            language_codes=[self._language],
            model=self._model,
            features=RecognitionFeatures(
                enable_word_time_offsets=True,
                enable_automatic_punctuation=True,
            ),
        )
        request = RecognizeRequest(
            recognizer=self._recognizer,
            config=config,
            content=audio_bytes,
        )

        def _call() -> TranscriptionResult:
            started = time.perf_counter()
            try:
                response = self._client.recognize(request=request)
            except Exception as exc:
                _classify_and_raise(exc)
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            logger.info(
                "chirp transcription completed: duration_ms=%d audio=%s",
                elapsed_ms,
                audio_path.name,
            )
            return _to_domain(response, model=self._model, language=self._language)

        return retry_on_transient(_call, step=_STEP)


def _project_from_sa_json(path: str | None) -> str | None:
    if not path:
        return None
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    value = data.get("project_id")
    return str(value) if value else None


def _classify_and_raise(exc: Exception) -> None:
    """Classify a Google API exception as transient or permanent."""
    if isinstance(exc, (DeadlineExceeded, ServiceUnavailable, ResourceExhausted)):
        raise TransientError(str(exc), step=_STEP) from exc
    if isinstance(exc, (TimeoutError, ConnectionError)):
        raise TransientError(str(exc), step=_STEP) from exc
    if isinstance(exc, GoogleAPICallError):
        raise PermanentError(str(exc), step=_STEP) from exc
    raise PermanentError(str(exc), step=_STEP) from exc


def _duration_to_ms(duration: Any) -> int:
    """Convert protobuf Duration (seconds/nanos) or timedelta to ms."""
    if duration is None:
        return 0
    seconds = getattr(duration, "seconds", None)
    nanos = getattr(duration, "nanos", None)
    if seconds is not None or nanos is not None:
        return int((seconds or 0) * 1000 + (nanos or 0) / 1_000_000)
    total_seconds = getattr(duration, "total_seconds", None)
    if callable(total_seconds):
        return int(total_seconds() * 1000)
    return 0


def _chunk_words_to_segments(words: list[Word]) -> list[Segment]:
    """Group words into subtitle phrases based on silence gaps and duration cap."""
    segments: list[Segment] = []
    if not words:
        return segments

    buf: list[Word] = [words[0]]
    for w in words[1:]:
        prev_end = buf[-1].end_ms
        phrase_start = buf[0].start_ms
        gap = w.start_ms - prev_end
        span = w.end_ms - phrase_start
        if gap >= _PHRASE_GAP_MS or span > _PHRASE_MAX_MS:
            segments.append(_words_to_segment(buf))
            buf = [w]
        else:
            buf.append(w)
    segments.append(_words_to_segment(buf))
    return segments


def _words_to_segment(words: list[Word]) -> Segment:
    text = "".join(w.text for w in words).strip()
    return Segment(start_ms=words[0].start_ms, end_ms=words[-1].end_ms, text=text)


def _to_domain(response: Any, *, model: str, language: str) -> TranscriptionResult:
    """Convert Speech v2 RecognizeResponse to domain TranscriptionResult.

    Chirp typically returns a single long result per sync call; we re-chunk
    into subtitle-friendly phrases using word-level timestamps.
    """
    words: list[Word] = []
    text_parts: list[str] = []
    total_end_ms = 0

    for result in response.results:
        alternatives = list(result.alternatives)
        if not alternatives:
            continue
        top = alternatives[0]

        seg_text = (top.transcript or "").strip()
        if seg_text:
            text_parts.append(seg_text)

        for w in top.words:
            w_start = _duration_to_ms(w.start_offset)
            w_end = _duration_to_ms(w.end_offset)
            if w_start > w_end:
                w_end = w_start
            total_end_ms = max(total_end_ms, w_end)
            words.append(Word(start_ms=w_start, end_ms=w_end, text=w.word or ""))

        if not top.words:
            end_ms = _duration_to_ms(getattr(result, "result_end_offset", None))
            total_end_ms = max(total_end_ms, end_ms)

    segments = _chunk_words_to_segments(words)

    return TranscriptionResult(
        text=" ".join(text_parts),
        language=language,
        segments=segments,
        words=words,
        speakers=[Speaker(speaker_id=sid, turns=[]) for sid in []],
        audio_duration_sec=total_end_ms / 1000,
        model=model,
    )
