"""Tests for src.infra.chirp."""

from __future__ import annotations

import wave
from pathlib import Path
from types import SimpleNamespace

import pytest
from google.api_core import exceptions as gax_exceptions

from src.errors import PermanentError, TransientError
from src.infra.chirp import (
    ChirpClient,
    _classify_and_raise,
    _duration_proto_to_ms,
    _probe_wav_duration_sec,
    _results_to_domain,
)


def _duration(seconds: float) -> SimpleNamespace:
    """Build an object that quacks like a google Duration proto."""
    total_nanos = round(seconds * 1_000_000_000)
    whole = total_nanos // 1_000_000_000
    nanos = total_nanos % 1_000_000_000
    return SimpleNamespace(seconds=whole, nanos=nanos)


def _word(
    text: str,
    start_sec: float,
    end_sec: float,
    confidence: float | None = None,
) -> SimpleNamespace:
    return SimpleNamespace(
        word=text,
        start_offset=_duration(start_sec),
        end_offset=_duration(end_sec),
        confidence=confidence,
    )


def _result(
    transcript: str,
    words: list[SimpleNamespace],
    result_end_sec: float,
) -> SimpleNamespace:
    return SimpleNamespace(
        alternatives=[SimpleNamespace(transcript=transcript, words=words)],
        result_end_offset=_duration(result_end_sec),
    )


class TestDurationProtoToMs:
    def test_zero_duration(self) -> None:
        assert _duration_proto_to_ms(_duration(0.0)) == 0

    def test_sub_second(self) -> None:
        assert _duration_proto_to_ms(_duration(0.250)) == 250

    def test_whole_seconds(self) -> None:
        assert _duration_proto_to_ms(_duration(3.0)) == 3000

    def test_mixed(self) -> None:
        assert _duration_proto_to_ms(_duration(1.5)) == 1500

    def test_none_returns_zero(self) -> None:
        assert _duration_proto_to_ms(None) == 0


class TestResultsToDomain:
    def test_empty_results(self) -> None:
        tr = _results_to_domain(
            results=[],
            audio_duration_sec=12.3,
            model="chirp_3",
            language="ja-JP",
        )
        assert tr.segments == []
        assert tr.words == []
        assert tr.text == ""
        assert tr.language == "ja-JP"
        assert tr.model == "chirp_3"
        assert tr.audio_duration_sec == pytest.approx(12.3)

    def test_single_result_with_words(self) -> None:
        result = _result(
            transcript="こんにちは 世界",
            words=[
                _word("こんにちは", 0.2, 0.8, confidence=0.9),
                _word("世界", 1.0, 1.5, confidence=0.85),
            ],
            result_end_sec=1.5,
        )
        tr = _results_to_domain(
            results=[result],
            audio_duration_sec=2.0,
            model="chirp_3",
            language="ja-JP",
        )

        assert len(tr.segments) == 1
        seg = tr.segments[0]
        assert seg.start_ms == 200
        assert seg.end_ms == 1500
        assert seg.text == "こんにちは 世界"
        assert seg.speaker_id is None

        assert len(tr.words) == 2
        assert tr.words[0].text == "こんにちは"
        assert tr.words[0].start_ms == 200
        assert tr.words[0].end_ms == 800
        assert tr.words[0].confidence == pytest.approx(0.9)
        assert tr.words[1].text == "世界"

    def test_multiple_results(self) -> None:
        r1 = _result("first phrase", [_word("first", 0.0, 0.4), _word("phrase", 0.5, 1.0)], 1.0)
        r2 = _result("second", [_word("second", 2.0, 2.8)], 2.8)
        tr = _results_to_domain(
            results=[r1, r2],
            audio_duration_sec=3.0,
            model="chirp_3",
            language="ja-JP",
        )
        assert len(tr.segments) == 2
        assert tr.segments[0].text == "first phrase"
        assert tr.segments[1].text == "second"
        assert tr.segments[1].start_ms == 2000
        assert tr.segments[1].end_ms == 2800
        assert len(tr.words) == 3
        assert tr.text == "first phrase second"

    def test_result_without_words_uses_result_end(self) -> None:
        """Segments derive start from previous end when word timings are absent."""
        r1 = _result("alpha", [], 1.0)
        r2 = _result("beta", [], 2.5)
        tr = _results_to_domain(
            results=[r1, r2],
            audio_duration_sec=3.0,
            model="chirp_3",
            language="ja-JP",
        )
        assert tr.segments[0].start_ms == 0
        assert tr.segments[0].end_ms == 1000
        assert tr.segments[1].start_ms == 1000
        assert tr.segments[1].end_ms == 2500

    def test_whitespace_only_transcript_skipped(self) -> None:
        r = _result("   ", [_word("ignored", 0.0, 0.1)], 0.1)
        tr = _results_to_domain(
            results=[r],
            audio_duration_sec=1.0,
            model="chirp_3",
            language="ja-JP",
        )
        assert tr.segments == []
        assert tr.words == []


class TestClassifyAndRaise:
    def test_service_unavailable_is_transient(self) -> None:
        with pytest.raises(TransientError):
            _classify_and_raise(gax_exceptions.ServiceUnavailable("down"))

    def test_deadline_exceeded_is_transient(self) -> None:
        with pytest.raises(TransientError):
            _classify_and_raise(gax_exceptions.DeadlineExceeded("slow"))

    def test_resource_exhausted_is_transient(self) -> None:
        with pytest.raises(TransientError):
            _classify_and_raise(gax_exceptions.ResourceExhausted("quota"))

    def test_invalid_argument_is_permanent(self) -> None:
        with pytest.raises(PermanentError):
            _classify_and_raise(gax_exceptions.InvalidArgument("bad config"))

    def test_permission_denied_is_permanent(self) -> None:
        with pytest.raises(PermanentError):
            _classify_and_raise(gax_exceptions.PermissionDenied("no"))

    def test_unauthenticated_is_permanent(self) -> None:
        with pytest.raises(PermanentError):
            _classify_and_raise(gax_exceptions.Unauthenticated("who?"))

    def test_generic_exception_is_permanent(self) -> None:
        with pytest.raises(PermanentError):
            _classify_and_raise(ValueError("unexpected"))


class TestProbeWavDuration:
    def test_reads_wav_duration(self, tmp_path: Path) -> None:
        wav_path = tmp_path / "sample.wav"
        frame_rate = 16000
        duration_sec = 1.5
        frame_count = int(frame_rate * duration_sec)
        with wave.open(str(wav_path), "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(frame_rate)
            wav.writeframes(b"\x00\x00" * frame_count)

        assert _probe_wav_duration_sec(wav_path) == pytest.approx(duration_sec)


class TestChirpClientInit:
    def test_missing_project_id_raises(self) -> None:
        with pytest.raises(PermanentError, match="GCP_PROJECT_ID"):
            ChirpClient(project_id="")

    def test_missing_location_raises(self) -> None:
        with pytest.raises(PermanentError, match="CHIRP_LOCATION"):
            ChirpClient(project_id="p", location="")
