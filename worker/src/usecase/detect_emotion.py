"""Emotion detection use case: audio + transcript segments → emotion.json."""

from __future__ import annotations

import wave
from pathlib import Path
from typing import Any

import numpy as np

from src.domain.emotion import EmotionResult, EmotionSegment
from src.infra.emotion_model import EmotionPredictor
from src.utils.io import read_json, write_json

_SAMPLING_RATE = 16000
_MIN_CHUNK_SAMPLES = _SAMPLING_RATE  # 1 second minimum


def _load_wav_signal(audio_path: Path) -> np.ndarray:
    """Load 16kHz mono WAV as float32 numpy array."""
    with wave.open(str(audio_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def _extract_chunk(signal: np.ndarray, start_ms: int, end_ms: int) -> np.ndarray:
    """Extract audio chunk by millisecond range."""
    start_sample = int(start_ms * _SAMPLING_RATE / 1000)
    end_sample = int(end_ms * _SAMPLING_RATE / 1000)
    start_sample = max(0, min(start_sample, len(signal)))
    end_sample = max(start_sample, min(end_sample, len(signal)))
    return signal[start_sample:end_sample]


def detect_emotion(
    audio_path: Path,
    out_dir: Path,
    *,
    model_name: str = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
    device: str = "cpu",
) -> dict[str, str]:
    """Run emotion detection on audio segments from transcript.

    Reads transcript.json for segment boundaries, runs emotion model
    on each segment, writes emotion.json.

    Returns dict of artifact name → file path.
    """
    transcript_path = out_dir / "transcript.json"
    transcript: dict[str, Any] = read_json(transcript_path)
    segments_data: list[dict[str, Any]] = transcript.get("segments", [])

    if not segments_data:
        empty_result = EmotionResult(segments=[], model=model_name)
        emotion_path = out_dir / "emotion.json"
        write_json(emotion_path, empty_result.to_dict())
        return {"emotion": str(emotion_path)}

    signal = _load_wav_signal(audio_path)
    predictor = EmotionPredictor(model_name=model_name, device=device)

    emotion_segments: list[EmotionSegment] = []

    for seg in segments_data:
        start_ms = int(seg["start_ms"])
        end_ms = int(seg["end_ms"])
        chunk = _extract_chunk(signal, start_ms, end_ms)

        if len(chunk) < _MIN_CHUNK_SAMPLES:
            continue

        emotion = predictor.predict(chunk)
        emotion_segments.append(
            EmotionSegment(
                start_ms=start_ms,
                end_ms=end_ms,
                emotion=emotion,
                speaker_id=seg.get("speaker_id"),
            )
        )

    result = EmotionResult(segments=emotion_segments, model=predictor.model_name)
    emotion_path = out_dir / "emotion.json"
    write_json(emotion_path, result.to_dict())
    return {"emotion": str(emotion_path)}
