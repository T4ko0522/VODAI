"""Tests for src.usecase.detect_emotion."""

from __future__ import annotations

import json
import wave
from pathlib import Path
from unittest import mock

import numpy as np
import pytest

from src.domain.emotion import EmotionValue
from src.errors import PermanentError
from src.usecase import detect_emotion as de
from src.usecase.detect_emotion import _read_wav_chunk, detect_emotion

_SR = 16000


def _write_pcm16_wav(
    path: Path,
    *,
    samples: np.ndarray | None = None,
    duration_sec: float = 1.0,
    framerate: int = _SR,
    nchannels: int = 1,
) -> None:
    """Write a 16-bit PCM WAV used as the canonical input contract."""
    if samples is None:
        n_frames = int(duration_sec * framerate)
        samples = np.zeros(n_frames * nchannels, dtype=np.int16)
    elif samples.dtype != np.int16:
        samples = samples.astype(np.int16)

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(nchannels)
        wf.setsampwidth(2)
        wf.setframerate(framerate)
        wf.writeframes(samples.tobytes())


def _write_transcript(path: Path, segments: list[dict[str, object]]) -> None:
    path.write_text(
        json.dumps({"segments": segments}, ensure_ascii=False),
        encoding="utf-8",
    )


class TestReadWavChunk:
    """Boundary clamping and WAV header validation."""

    def test_clamps_end_past_audio_length(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        _write_pcm16_wav(wav_path, duration_sec=2.0)
        chunk = _read_wav_chunk(wav_path, start_ms=1500, end_ms=3000)
        assert len(chunk) == int(0.5 * _SR)

    def test_clamps_negative_start_to_zero(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        _write_pcm16_wav(wav_path, duration_sec=1.0)
        chunk = _read_wav_chunk(wav_path, start_ms=-500, end_ms=500)
        assert len(chunk) == int(0.5 * _SR)

    def test_inverted_range_returns_empty(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        _write_pcm16_wav(wav_path, duration_sec=1.0)
        chunk = _read_wav_chunk(wav_path, start_ms=600, end_ms=500)
        assert len(chunk) == 0
        assert chunk.dtype == np.float32

    def test_int16_normalized_to_float32_unit_range(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        # constant amplitude → predictable normalized value
        amplitude = 16384  # ~0.5 in normalized [-1, 1]
        samples = np.full(_SR, amplitude, dtype=np.int16)
        _write_pcm16_wav(wav_path, samples=samples)
        chunk = _read_wav_chunk(wav_path, start_ms=0, end_ms=1000)
        assert chunk.dtype == np.float32
        assert np.allclose(chunk, amplitude / 32768.0, atol=1e-3)

    def test_rejects_wrong_framerate(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        _write_pcm16_wav(wav_path, framerate=44100)
        with pytest.raises(PermanentError, match="framerate=44100"):
            _read_wav_chunk(wav_path, start_ms=0, end_ms=500)

    def test_rejects_stereo(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        _write_pcm16_wav(wav_path, duration_sec=1.0, nchannels=2)
        with pytest.raises(PermanentError, match="channels=2"):
            _read_wav_chunk(wav_path, start_ms=0, end_ms=500)

    def test_rejects_non_16bit(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "audio.wav"
        # 8-bit PCM is unsigned in WAV (offset 128)
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(1)
            wf.setframerate(_SR)
            wf.writeframes(b"\x80" * _SR)
        with pytest.raises(PermanentError, match="sampwidth=1"):
            _read_wav_chunk(wav_path, start_ms=0, end_ms=500)


class _StubPredictor:
    """Drop-in stand-in for EmotionPredictor returning deterministic AVD values."""

    def __init__(self, *, model_name: str = "stub-emotion") -> None:
        self._model_name = model_name
        self.call_lengths: list[int] = []

    @property
    def model_name(self) -> str:
        return self._model_name

    def predict(self, signal: np.ndarray) -> EmotionValue:
        self.call_lengths.append(len(signal))
        return EmotionValue(arousal=0.4, dominance=0.5, valence=0.6)


class TestDetectEmotion:
    """End-to-end behaviour of the detect_emotion use case."""

    def test_empty_transcript_writes_empty_result_without_loading_model(
        self, tmp_path: Path
    ) -> None:
        audio_path = tmp_path / "audio.wav"
        _write_pcm16_wav(audio_path, duration_sec=2.0)
        _write_transcript(tmp_path / "transcript.json", [])

        with mock.patch.object(de, "EmotionPredictor") as predictor_cls:
            artifacts = detect_emotion(
                audio_path=audio_path,
                out_dir=tmp_path,
                model_name="stub-emotion",
            )

        # Predictor must NOT be instantiated when there are no segments —
        # this keeps cold start cheap for empty transcripts.
        predictor_cls.assert_not_called()

        emotion_path = Path(artifacts["emotion"])
        data = json.loads(emotion_path.read_text(encoding="utf-8"))
        assert data == {"model": "stub-emotion", "segments": []}

    def test_skips_segments_shorter_than_one_second(self, tmp_path: Path) -> None:
        audio_path = tmp_path / "audio.wav"
        _write_pcm16_wav(audio_path, duration_sec=3.0)
        _write_transcript(
            tmp_path / "transcript.json",
            [
                {"start_ms": 0, "end_ms": 500, "text": "short"},
                {"start_ms": 1000, "end_ms": 2500, "text": "long"},
            ],
        )

        stub = _StubPredictor()
        with mock.patch.object(de, "EmotionPredictor", return_value=stub):
            detect_emotion(audio_path=audio_path, out_dir=tmp_path)

        data = json.loads((tmp_path / "emotion.json").read_text(encoding="utf-8"))
        assert len(data["segments"]) == 1
        assert data["segments"][0]["start_ms"] == 1000
        assert data["segments"][0]["end_ms"] == 2500
        # Only the long segment must reach the predictor.
        assert len(stub.call_lengths) == 1

    def test_propagates_speaker_id_and_computes_rms(self, tmp_path: Path) -> None:
        audio_path = tmp_path / "audio.wav"
        amplitude = 16384
        samples = np.full(int(2.0 * _SR), amplitude, dtype=np.int16)
        _write_pcm16_wav(audio_path, samples=samples)
        _write_transcript(
            tmp_path / "transcript.json",
            [
                {
                    "start_ms": 0,
                    "end_ms": 1500,
                    "text": "hi",
                    "speaker_id": "spk_1",
                }
            ],
        )

        with mock.patch.object(de, "EmotionPredictor", return_value=_StubPredictor()):
            detect_emotion(audio_path=audio_path, out_dir=tmp_path)

        data = json.loads((tmp_path / "emotion.json").read_text(encoding="utf-8"))
        seg = data["segments"][0]
        assert seg["speaker_id"] == "spk_1"
        assert seg["rms"] == pytest.approx(amplitude / 32768.0, rel=1e-3)
        assert seg["emotion"] == {"arousal": 0.4, "dominance": 0.5, "valence": 0.6}

    def test_emotion_json_schema_is_stable(self, tmp_path: Path) -> None:
        audio_path = tmp_path / "audio.wav"
        _write_pcm16_wav(audio_path, duration_sec=2.0)
        _write_transcript(
            tmp_path / "transcript.json",
            [{"start_ms": 0, "end_ms": 1500, "text": "x"}],
        )

        with mock.patch.object(
            de,
            "EmotionPredictor",
            return_value=_StubPredictor(model_name="stub-emotion"),
        ):
            detect_emotion(
                audio_path=audio_path,
                out_dir=tmp_path,
                # Input model_name is overridden by predictor.model_name in the result.
                model_name="audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
            )

        data = json.loads((tmp_path / "emotion.json").read_text(encoding="utf-8"))
        assert set(data.keys()) == {"model", "segments"}
        assert data["model"] == "stub-emotion"
        seg = data["segments"][0]
        assert set(seg.keys()) == {"start_ms", "end_ms", "emotion", "rms", "speaker_id"}
        assert set(seg["emotion"].keys()) == {"arousal", "dominance", "valence"}

    def test_invalid_wav_format_propagates_permanent_error(self, tmp_path: Path) -> None:
        audio_path = tmp_path / "audio.wav"
        _write_pcm16_wav(audio_path, framerate=44100, duration_sec=2.0)
        _write_transcript(
            tmp_path / "transcript.json",
            [{"start_ms": 0, "end_ms": 1500, "text": "x"}],
        )

        with mock.patch.object(de, "EmotionPredictor", return_value=_StubPredictor()):
            with pytest.raises(PermanentError, match="emotion_audio_read|framerate"):
                detect_emotion(audio_path=audio_path, out_dir=tmp_path)
