"""Tests for pyannote_diarize pure-logic helpers.

The pyannote ``Pipeline`` itself needs GPU / network / HF access and is
not exercised here; we only verify the annotation → domain conversion.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass

from src.infra.pyannote_diarize import _annotation_to_turns


@dataclass(frozen=True)
class _FakeSegment:
    start: float
    end: float


class _FakeAnnotation:
    """Minimal stand-in for ``pyannote.core.Annotation``.

    Only implements ``itertracks(yield_label=True)`` the way the wrapper
    uses it.
    """

    def __init__(self, tracks: list[tuple[float, float, str]]) -> None:
        self._tracks = tracks

    def itertracks(  # noqa: FBT001, FBT002
        self, yield_label: bool = True,
    ) -> Iterator[tuple[_FakeSegment, str, str]]:
        for start, end, label in self._tracks:
            yield _FakeSegment(start=start, end=end), f"track_{label}", label


def test_annotation_conversion_basic() -> None:
    ann = _FakeAnnotation(
        [
            (0.0, 1.2, "SPEAKER_00"),
            (1.2, 2.5, "SPEAKER_01"),
            (2.5, 4.0, "SPEAKER_00"),
        ]
    )
    turns = _annotation_to_turns(ann)
    assert len(turns) == 3
    assert turns[0].start_ms == 0
    assert turns[0].end_ms == 1200
    assert turns[0].speaker_id == "SPEAKER_00"
    assert turns[1].start_ms == 1200
    assert turns[1].end_ms == 2500
    assert turns[1].speaker_id == "SPEAKER_01"


def test_annotation_drops_zero_duration() -> None:
    ann = _FakeAnnotation(
        [
            (0.0, 1.0, "A"),
            (1.5, 1.5, "B"),  # zero duration -> skipped
            (2.0, 3.0, "C"),
        ]
    )
    turns = _annotation_to_turns(ann)
    speakers = [t.speaker_id for t in turns]
    assert speakers == ["A", "C"]


def test_annotation_sorted_by_start() -> None:
    ann = _FakeAnnotation(
        [
            (5.0, 6.0, "B"),
            (0.0, 1.0, "A"),
            (2.0, 3.0, "C"),
        ]
    )
    turns = _annotation_to_turns(ann)
    starts = [t.start_ms for t in turns]
    assert starts == sorted(starts)


def test_annotation_sub_millisecond_precision_rounds_down() -> None:
    ann = _FakeAnnotation([(0.1234, 0.5678, "X")])
    turns = _annotation_to_turns(ann)
    assert turns[0].start_ms == 123
    assert turns[0].end_ms == 567
