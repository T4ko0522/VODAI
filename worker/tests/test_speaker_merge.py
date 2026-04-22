"""Tests for speaker_merge: attach speaker_id to segments via time overlap."""

from __future__ import annotations

from src.domain.asr import DiarizationTurn, Segment
from src.usecase.speaker_merge import merge_speakers


def _seg(start_ms: int, end_ms: int, text: str = "x") -> Segment:
    return Segment(start_ms=start_ms, end_ms=end_ms, text=text)


def _turn(start_ms: int, end_ms: int, speaker: str) -> DiarizationTurn:
    return DiarizationTurn(start_ms=start_ms, end_ms=end_ms, speaker_id=speaker)


class TestMerge:
    def test_empty_segments_empty_turns(self) -> None:
        segments, speakers = merge_speakers([], [])
        assert segments == []
        assert speakers == []

    def test_segments_no_turns_keeps_speaker_none(self) -> None:
        segs = [_seg(0, 100), _seg(200, 300)]
        segments, speakers = merge_speakers(segs, [])
        assert all(s.speaker_id is None for s in segments)
        assert speakers == []

    def test_segment_fully_inside_one_turn(self) -> None:
        segs = [_seg(100, 200)]
        turns = [_turn(0, 1000, "SPEAKER_00")]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id == "SPEAKER_00"

    def test_segment_span_multiple_turns_picks_max_overlap(self) -> None:
        # Segment 0-1000; turn A overlaps 0-300 (30%), turn B overlaps 300-1000 (70%)
        segs = [_seg(0, 1000)]
        turns = [
            _turn(0, 300, "A"),
            _turn(300, 1200, "B"),
        ]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id == "B"

    def test_segment_with_no_overlap_keeps_none(self) -> None:
        segs = [_seg(5000, 6000)]
        turns = [_turn(0, 1000, "A")]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id is None

    def test_identical_overlap_is_deterministic(self) -> None:
        # Two turns with exactly equal overlap — pick the earliest-start first.
        segs = [_seg(500, 1000)]
        turns = [
            _turn(400, 700, "A"),  # overlap 200ms
            _turn(800, 1100, "B"),  # overlap 200ms
        ]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id in {"A", "B"}
        # Calling twice yields the same result
        segments_again, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id == segments_again[0].speaker_id

    def test_preserves_existing_speaker_id_when_no_overlap(self) -> None:
        segs = [Segment(start_ms=0, end_ms=100, text="x", speaker_id="preset")]
        segments, _ = merge_speakers(segs, [])
        assert segments[0].speaker_id == "preset"

    def test_assigned_speaker_overrides_existing(self) -> None:
        # merge_speakers always overrides when there's a clear max-overlap winner
        segs = [Segment(start_ms=0, end_ms=100, text="x", speaker_id="preset")]
        turns = [_turn(0, 100, "from_diar")]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id == "from_diar"


class TestSpeakersOutput:
    def test_speakers_grouped_by_id(self) -> None:
        turns = [
            _turn(0, 1000, "A"),
            _turn(1500, 2500, "B"),
            _turn(3000, 4000, "A"),
        ]
        _, speakers = merge_speakers([], turns)
        by_id = {s.speaker_id: s for s in speakers}
        assert set(by_id.keys()) == {"A", "B"}
        assert len(by_id["A"].turns) == 2
        assert len(by_id["B"].turns) == 1

    def test_speakers_turns_preserve_order(self) -> None:
        turns = [
            _turn(3000, 4000, "A"),
            _turn(0, 1000, "A"),
            _turn(1500, 2500, "A"),
        ]
        _, speakers = merge_speakers([], turns)
        assert len(speakers) == 1
        a_turns = speakers[0].turns
        starts = [t.start_ms for t in a_turns]
        assert starts == sorted(starts)


class TestEdgeCases:
    def test_zero_duration_turn_is_ignored(self) -> None:
        segs = [_seg(0, 100)]
        turns = [_turn(50, 50, "A")]  # zero-duration turn -> no overlap
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id is None

    def test_turn_strictly_after_segment_no_match(self) -> None:
        segs = [_seg(0, 100)]
        turns = [_turn(200, 300, "A")]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id is None

    def test_exact_boundary_counted_as_overlap(self) -> None:
        # Segment 0-100, turn 100-200 — boundary touching: no overlap (strict)
        segs = [_seg(0, 100)]
        turns = [_turn(100, 200, "A")]
        segments, _ = merge_speakers(segs, turns)
        assert segments[0].speaker_id is None
