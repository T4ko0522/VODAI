"""Emotion detection use case: audio + transcript segments -> emotion.json."""

from __future__ import annotations

import logging
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np

from src.domain.emotion import EmotionResult, EmotionSegment
from src.errors import PermanentError
from src.infra.emotion_model import EmotionPredictor
from src.utils.io import read_json, write_json

logger = logging.getLogger(__name__)

_SAMPLING_RATE = 16000
_MIN_CHUNK_SAMPLES = _SAMPLING_RATE  # 1 second minimum
_EXPECTED_SAMPWIDTH = 2  # 16-bit PCM
_WAV_READ_STEP = "emotion_audio_read"


def _read_wav_chunk(audio_path: Path, start_ms: int, end_ms: int) -> np.ndarray:
    """Read a specific time range from a 16kHz mono 16-bit PCM WAV.

    The worker pipeline always extracts audio to this format via
    ``src.audio.extract``. Rejecting other formats with a
    ``PermanentError`` keeps the int16 -> float32 normalization below
    valid and surfaces input contract violations explicitly instead of
    masking them as silent / distorted output.
    """
    start_sample = int(start_ms * _SAMPLING_RATE / 1000)
    end_sample = int(end_ms * _SAMPLING_RATE / 1000)

    with wave.open(str(audio_path), "rb") as wf:
        framerate = wf.getframerate()
        nchannels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        if (
            framerate != _SAMPLING_RATE
            or nchannels != 1
            or sampwidth != _EXPECTED_SAMPWIDTH
        ):
            raise PermanentError(
                f"unexpected WAV format for {audio_path.name}: "
                f"framerate={framerate} channels={nchannels} sampwidth={sampwidth}; "
                f"expected {_SAMPLING_RATE}Hz mono {_EXPECTED_SAMPWIDTH * 8}-bit PCM",
                step=_WAV_READ_STEP,
            )
        n_frames = wf.getnframes()
        start_sample = max(0, min(start_sample, n_frames))
        end_sample = max(start_sample, min(end_sample, n_frames))
        chunk_frames = end_sample - start_sample
        if chunk_frames <= 0:
            return np.array([], dtype=np.float32)
        wf.setpos(start_sample)
        raw = wf.readframes(chunk_frames)

    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def detect_emotion(
    audio_path: Path,
    out_dir: Path,
    *,
    model_name: str = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
    device: str = "cpu",
) -> dict[str, str]:
    """Run emotion detection on audio segments from transcript.

    Reads transcript.json for segment boundaries, reads only the needed
    audio range per segment (no full-file memory load), runs emotion model
    on each segment, writes emotion.json.

    Returns dict of artifact name -> file path.
    """
    logger.info("emotion detection started: model=%s device=%s", model_name, device)
    started = time.perf_counter()

    transcript_path = out_dir / "transcript.json"
    transcript: dict[str, Any] = read_json(transcript_path)
    segments_data: list[dict[str, Any]] = transcript.get("segments", [])

    if not segments_data:
        logger.info("emotion detection skipped: no segments in transcript")
        empty_result = EmotionResult(segments=[], model=model_name)
        emotion_path = out_dir / "emotion.json"
        write_json(emotion_path, empty_result.to_dict())
        return {"emotion": str(emotion_path)}

    predictor = EmotionPredictor(model_name=model_name, device=device)

    emotion_segments: list[EmotionSegment] = []
    skipped = 0

    for seg in segments_data:
        start_ms = int(seg["start_ms"])
        end_ms = int(seg["end_ms"])
        chunk = _read_wav_chunk(audio_path, start_ms, end_ms)

        if len(chunk) < _MIN_CHUNK_SAMPLES:
            skipped += 1
            continue

        emotion = predictor.predict(chunk)
        rms = float(np.sqrt(np.mean(chunk.astype(np.float64) ** 2)))
        emotion_segments.append(
            EmotionSegment(
                start_ms=start_ms,
                end_ms=end_ms,
                emotion=emotion,
                rms=rms,
                speaker_id=seg.get("speaker_id"),
            )
        )

    result = EmotionResult(segments=emotion_segments, model=predictor.model_name)
    emotion_path = out_dir / "emotion.json"
    write_json(emotion_path, result.to_dict())

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    logger.info(
        "emotion detection completed: segments=%d skipped=%d duration_ms=%d",
        len(emotion_segments),
        skipped,
        elapsed_ms,
    )
    return {"emotion": str(emotion_path)}
