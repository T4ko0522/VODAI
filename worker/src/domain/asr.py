"""ASR domain types."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class Word:
    """Word-level transcription with timestamp."""

    start_ms: int
    end_ms: int
    text: str
    confidence: float | None = None


@dataclass
class Segment:
    """Transcription segment with timestamp and optional speaker."""

    start_ms: int
    end_ms: int
    text: str
    speaker_id: str | None = None


@dataclass
class SpeakerTurn:
    """A continuous speech turn by a single speaker."""

    start_ms: int
    end_ms: int


@dataclass
class Speaker:
    """Speaker with their speech turns."""

    speaker_id: str
    turns: list[SpeakerTurn] = field(default_factory=list)


@dataclass
class TranscriptionResult:
    """Complete transcription output from ASR pipeline."""

    text: str
    language: str | None
    segments: list[Segment]
    words: list[Word]
    speakers: list[Speaker]
    audio_duration_sec: float
    model: str

    def to_transcript_dict(self) -> dict[str, Any]:
        """Serialize to transcript.json format."""
        return {
            "language": self.language,
            "duration_ms": int(self.audio_duration_sec * 1000),
            "model": self.model,
            "segments": [asdict(s) for s in self.segments],
            "words": [asdict(w) for w in self.words],
        }

    def to_speakers_dict(self) -> dict[str, Any]:
        """Serialize to speakers.json format."""
        return {
            "speakers": [asdict(s) for s in self.speakers],
        }
