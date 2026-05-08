"""Google Cloud Speech-to-Text v2 (Chirp 3) client.

Short audio (<= ``_SYNC_MAX_DURATION_SEC``) is transcribed via the sync
``recognize`` API with inline bytes. Longer audio is uploaded to a GCS
staging bucket and transcribed via the async ``batch_recognize`` API.
Speaker diarization is intentionally left to pyannote — the Chirp side
is only responsible for verbatim text + word-level timestamps.
"""

from __future__ import annotations

import logging
import time
import uuid
import wave
from pathlib import Path
from typing import Any, NoReturn

from google.api_core import exceptions as gax_exceptions
from google.cloud.speech_v2 import SpeechClient
from google.cloud.speech_v2.types import cloud_speech

from src.domain.asr import Segment, TranscriptionResult, Word
from src.errors import PermanentError, TransientError
from src.utils.retry import retry_on_transient

logger = logging.getLogger(__name__)

_STEP = "chirp_transcribe"
_DEFAULT_MODEL = "chirp_3"
_DEFAULT_LOCATION = "asia-south1"
_DEFAULT_LANGUAGE = "ja-JP"
_SYNC_MAX_DURATION_SEC = 55.0  # keep a margin below the 1-minute limit
_BATCH_POLL_TIMEOUT_SEC = 1800.0  # 30 minutes; caller can raise for longer clips

_TRANSIENT_EXCEPTIONS: tuple[type[BaseException], ...] = (
    gax_exceptions.ServiceUnavailable,
    gax_exceptions.DeadlineExceeded,
    gax_exceptions.TooManyRequests,
    gax_exceptions.ResourceExhausted,
    gax_exceptions.InternalServerError,
    gax_exceptions.Aborted,
    gax_exceptions.GatewayTimeout,
    TimeoutError,
    ConnectionError,
    OSError,
)
_PERMANENT_EXCEPTIONS: tuple[type[BaseException], ...] = (
    gax_exceptions.InvalidArgument,
    gax_exceptions.FailedPrecondition,
    gax_exceptions.NotFound,
    gax_exceptions.PermissionDenied,
    gax_exceptions.Unauthenticated,
)


class ChirpClient:
    """Wrapper around Google Cloud Speech-to-Text v2 Chirp 3 models."""

    def __init__(
        self,
        *,
        project_id: str,
        location: str = _DEFAULT_LOCATION,
        model: str = _DEFAULT_MODEL,
        language_code: str = _DEFAULT_LANGUAGE,
        gcs_bucket: str = "",
        batch_poll_timeout_sec: float = _BATCH_POLL_TIMEOUT_SEC,
    ) -> None:
        if not project_id:
            raise PermanentError("GCP_PROJECT_ID is required for ChirpClient", step=_STEP)
        if not location:
            raise PermanentError("CHIRP_LOCATION is required", step=_STEP)

        self._project_id = project_id
        self._location = location
        self._model = model
        self._language_code = language_code
        self._gcs_bucket = gcs_bucket
        self._batch_poll_timeout_sec = batch_poll_timeout_sec

        api_endpoint = f"{location}-speech.googleapis.com"
        self._client = SpeechClient(client_options={"api_endpoint": api_endpoint})

    # -- Public API -------------------------------------------------------

    def transcribe(
        self,
        audio_path: Path,
        *,
        context_bias: list[str] | None = None,
    ) -> TranscriptionResult:
        """Transcribe ``audio_path`` and return a domain ``TranscriptionResult``.

        Selects the sync or batch API automatically based on the probed
        audio duration. ``context_bias`` is forwarded as an inline
        phrase set with boosted weights.
        """
        duration_sec = _probe_wav_duration_sec(audio_path)
        if duration_sec <= _SYNC_MAX_DURATION_SEC:
            return self._transcribe_sync(
                audio_path=audio_path,
                duration_sec=duration_sec,
                context_bias=context_bias,
            )
        return self._transcribe_batch(
            audio_path=audio_path,
            duration_sec=duration_sec,
            context_bias=context_bias,
        )

    # -- Sync path --------------------------------------------------------

    def _transcribe_sync(
        self,
        *,
        audio_path: Path,
        duration_sec: float,
        context_bias: list[str] | None,
    ) -> TranscriptionResult:
        audio_bytes = audio_path.read_bytes()
        config = self._build_recognition_config(context_bias=context_bias)
        recognizer = self._recognizer_name()

        def _call() -> TranscriptionResult:
            started = time.perf_counter()
            try:
                response = self._client.recognize(
                    request=cloud_speech.RecognizeRequest(
                        recognizer=recognizer,
                        config=config,
                        content=audio_bytes,
                    )
                )
            except Exception as exc:
                _classify_and_raise(exc)

            elapsed_ms = int((time.perf_counter() - started) * 1000)
            logger.info(
                "chirp sync transcription completed: "
                "duration_ms=%d audio=%s audio_duration_sec=%.2f",
                elapsed_ms,
                audio_path.name,
                duration_sec,
            )
            return _results_to_domain(
                results=list(response.results),
                audio_duration_sec=duration_sec,
                model=self._model,
                language=self._language_code,
            )

        return retry_on_transient(_call, step=_STEP)

    # -- Batch path -------------------------------------------------------

    def _transcribe_batch(
        self,
        *,
        audio_path: Path,
        duration_sec: float,
        context_bias: list[str] | None,
    ) -> TranscriptionResult:
        if not self._gcs_bucket:
            raise PermanentError(
                "CHIRP_GCS_BUCKET is required for audio longer than "
                f"{_SYNC_MAX_DURATION_SEC:.0f}s (duration={duration_sec:.1f}s)",
                step=_STEP,
            )

        blob_name = f"vodai-chirp-tmp/{uuid.uuid4().hex}/{audio_path.name}"
        gcs_uri = _upload_to_gcs(
            project_id=self._project_id,
            bucket=self._gcs_bucket,
            blob_name=blob_name,
            local_path=audio_path,
        )

        try:
            config = self._build_recognition_config(context_bias=context_bias)
            recognizer = self._recognizer_name()

            def _call() -> TranscriptionResult:
                started = time.perf_counter()
                try:
                    operation = self._client.batch_recognize(
                        request=cloud_speech.BatchRecognizeRequest(
                            recognizer=recognizer,
                            config=config,
                            files=[cloud_speech.BatchRecognizeFileMetadata(uri=gcs_uri)],
                            recognition_output_config=cloud_speech.RecognitionOutputConfig(
                                inline_response_config=cloud_speech.InlineOutputConfig(),
                            ),
                        )
                    )
                    response = operation.result(timeout=self._batch_poll_timeout_sec)
                except Exception as exc:
                    _classify_and_raise(exc)

                elapsed_ms = int((time.perf_counter() - started) * 1000)
                logger.info(
                    "chirp batch transcription completed: "
                    "duration_ms=%d gcs_uri=%s audio_duration_sec=%.2f",
                    elapsed_ms,
                    gcs_uri,
                    duration_sec,
                )

                file_result = response.results.get(gcs_uri)
                if file_result is None:
                    raise PermanentError(
                        f"batch_recognize returned no result for {gcs_uri}",
                        step=_STEP,
                    )
                if file_result.error and file_result.error.code != 0:
                    raise PermanentError(
                        f"batch_recognize file error: {file_result.error.message}",
                        step=_STEP,
                    )
                if file_result.transcript is None:
                    raise PermanentError(
                        f"batch_recognize transcript is empty for {gcs_uri}",
                        step=_STEP,
                    )

                return _results_to_domain(
                    results=list(file_result.transcript.results),
                    audio_duration_sec=duration_sec,
                    model=self._model,
                    language=self._language_code,
                )

            return retry_on_transient(_call, step=_STEP)
        finally:
            _delete_from_gcs(
                project_id=self._project_id,
                bucket=self._gcs_bucket,
                blob_name=blob_name,
            )

    # -- Helpers ----------------------------------------------------------

    def _recognizer_name(self) -> str:
        return f"projects/{self._project_id}/locations/{self._location}/recognizers/_"

    def _build_recognition_config(
        self,
        *,
        context_bias: list[str] | None,
    ) -> cloud_speech.RecognitionConfig:
        features = cloud_speech.RecognitionFeatures(
            enable_word_time_offsets=True,
            enable_automatic_punctuation=True,
        )
        kwargs: dict[str, Any] = {
            "auto_decoding_config": cloud_speech.AutoDetectDecodingConfig(),
            "language_codes": [self._language_code],
            "model": self._model,
            "features": features,
        }
        if context_bias:
            kwargs["adaptation"] = _build_adaptation(context_bias)
        return cloud_speech.RecognitionConfig(**kwargs)


# -- Module-level helpers -------------------------------------------------


def _build_adaptation(phrases: list[str]) -> cloud_speech.SpeechAdaptation:
    """Build an inline phrase set with uniform boost for context biasing."""
    phrase_set = cloud_speech.PhraseSet(
        phrases=[cloud_speech.PhraseSet.Phrase(value=term, boost=10.0) for term in phrases if term]
    )
    return cloud_speech.SpeechAdaptation(
        phrase_sets=[
            cloud_speech.SpeechAdaptation.AdaptationPhraseSet(inline_phrase_set=phrase_set)
        ]
    )


def _probe_wav_duration_sec(audio_path: Path) -> float:
    """Read duration of a WAV file using the stdlib ``wave`` module.

    The worker pipeline always extracts audio to 16kHz mono WAV before
    ASR, so we can avoid an ffprobe subprocess here.
    """
    with wave.open(str(audio_path), "rb") as wav:
        frames = wav.getnframes()
        rate = wav.getframerate() or 1
        return frames / rate


def _classify_and_raise(exc: Exception) -> NoReturn:
    """Classify a google-api-core / gRPC exception as transient or permanent."""
    if isinstance(exc, _TRANSIENT_EXCEPTIONS):
        raise TransientError(str(exc), step=_STEP) from exc
    if isinstance(exc, _PERMANENT_EXCEPTIONS):
        raise PermanentError(str(exc), step=_STEP) from exc
    raise PermanentError(str(exc), step=_STEP) from exc


def _duration_proto_to_ms(duration: Any) -> int:
    """Convert a google Duration proto (or timedelta) to milliseconds."""
    if duration is None:
        return 0
    if hasattr(duration, "total_seconds"):
        return int(duration.total_seconds() * 1000)
    seconds = int(getattr(duration, "seconds", 0) or 0)
    nanos = int(getattr(duration, "nanos", 0) or 0)
    return seconds * 1000 + nanos // 1_000_000


def _results_to_domain(
    *,
    results: list[Any],
    audio_duration_sec: float,
    model: str,
    language: str,
) -> TranscriptionResult:
    """Convert Speech v2 ``SpeechRecognitionResult`` list to domain types."""
    segments: list[Segment] = []
    words: list[Word] = []
    full_text_parts: list[str] = []

    previous_end_ms = 0
    for result in results:
        alternatives = getattr(result, "alternatives", None) or []
        if not alternatives:
            continue
        top = alternatives[0]
        transcript = str(getattr(top, "transcript", "") or "").strip()
        if not transcript:
            continue

        raw_words = list(getattr(top, "words", None) or [])
        word_entries = [_word_to_domain(w) for w in raw_words]
        word_entries = [w for w in word_entries if w is not None]

        result_end_ms = _duration_proto_to_ms(getattr(result, "result_end_offset", None))

        if word_entries:
            seg_start = word_entries[0].start_ms
            seg_end = word_entries[-1].end_ms
        else:
            seg_start = previous_end_ms
            seg_end = result_end_ms if result_end_ms > seg_start else seg_start

        if seg_end < seg_start:
            seg_end = seg_start

        segments.append(Segment(start_ms=seg_start, end_ms=seg_end, text=transcript))
        words.extend(word_entries)
        full_text_parts.append(transcript)
        previous_end_ms = seg_end

    return TranscriptionResult(
        text=" ".join(full_text_parts),
        language=language,
        segments=segments,
        words=words,
        speakers=[],  # speaker diarization is handled separately by pyannote
        audio_duration_sec=audio_duration_sec,
        model=model,
    )


def _word_to_domain(raw_word: Any) -> Word | None:
    text = str(getattr(raw_word, "word", "") or "")
    if not text:
        return None
    start_ms = _duration_proto_to_ms(getattr(raw_word, "start_offset", None))
    end_ms = _duration_proto_to_ms(getattr(raw_word, "end_offset", None))
    if end_ms < start_ms:
        end_ms = start_ms
    confidence = getattr(raw_word, "confidence", None)
    return Word(
        start_ms=start_ms,
        end_ms=end_ms,
        text=text,
        confidence=float(confidence) if confidence else None,
    )


def _upload_to_gcs(
    *,
    project_id: str,
    bucket: str,
    blob_name: str,
    local_path: Path,
) -> str:
    """Upload ``local_path`` to ``gs://{bucket}/{blob_name}`` and return the URI."""
    try:
        storage_client = _build_storage_client(project_id)
        blob = storage_client.bucket(bucket).blob(blob_name)
        blob.upload_from_filename(str(local_path))
    except Exception as exc:
        _classify_and_raise(exc)

    uri = f"gs://{bucket}/{blob_name}"
    logger.info("chirp batch staging uploaded: uri=%s", uri)
    return uri


def _build_storage_client(project_id: str) -> Any:
    """Lazy import + instantiate ``google.cloud.storage.Client``.

    google-cloud-storage は grpc を引き連れて重いので、chirp バッチを実際に
    使うコードパスに到達したときだけ import する。複数の関数で同じ lazy
    import を書かないよう、ここに集約する。
    """
    from google.cloud.storage import Client as StorageClient

    return StorageClient(project=project_id)


def _delete_from_gcs(*, project_id: str, bucket: str, blob_name: str) -> None:
    """Best-effort delete of a staging blob; logs but does not raise on failure."""
    try:
        storage_client = _build_storage_client(project_id)
        storage_client.bucket(bucket).blob(blob_name).delete()
    except Exception as exc:
        logger.warning(
            "chirp batch staging cleanup failed: bucket=%s blob=%s error=%s",
            bucket,
            blob_name,
            exc,
        )
