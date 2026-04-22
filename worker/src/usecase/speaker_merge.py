"""Attach speaker IDs to phrase segments using diarization turn overlaps.

This module bridges the ASR output (phrase-level ``Segment`` list with
unknown speaker) and the diarization output (flat list of
``DiarizationTurn``), producing:

* ``segments`` with ``speaker_id`` filled in by max-overlap voting.
* ``speakers``: grouped ``Speaker`` objects suitable for the
  ``TranscriptionResult.speakers`` field.
"""

from __future__ import annotations

from src.domain.asr import DiarizationTurn, Segment, Speaker, SpeakerTurn


def _overlap_ms(a_start: int, a_end: int, b_start: int, b_end: int) -> int:
    """Strict overlap (touching boundaries don't count)."""
    lo = max(a_start, b_start)
    hi = min(a_end, b_end)
    return hi - lo if hi > lo else 0


def _assign_speaker(segment: Segment, turns: list[DiarizationTurn]) -> str | None:
    best_overlap = 0
    best_speaker: str | None = None
    best_start = 0
    for turn in turns:
        overlap = _overlap_ms(
            segment.start_ms, segment.end_ms, turn.start_ms, turn.end_ms
        )
        if overlap <= 0:
            continue
        if overlap > best_overlap or (
            overlap == best_overlap
            and best_speaker is not None
            and turn.start_ms < best_start
        ):
            best_overlap = overlap
            best_speaker = turn.speaker_id
            best_start = turn.start_ms
    return best_speaker


def _group_speakers(turns: list[DiarizationTurn]) -> list[Speaker]:
    by_id: dict[str, list[SpeakerTurn]] = {}
    for turn in turns:
        by_id.setdefault(turn.speaker_id, []).append(
            SpeakerTurn(start_ms=turn.start_ms, end_ms=turn.end_ms)
        )
    speakers: list[Speaker] = []
    for speaker_id, speaker_turns in by_id.items():
        speaker_turns.sort(key=lambda t: t.start_ms)
        speakers.append(Speaker(speaker_id=speaker_id, turns=speaker_turns))
    speakers.sort(key=lambda s: s.speaker_id)
    return speakers


def merge_speakers(
    segments: list[Segment],
    turns: list[DiarizationTurn],
) -> tuple[list[Segment], list[Speaker]]:
    """Attach speaker IDs to ASR segments and group turns by speaker.

    When no turn overlaps a segment, its existing ``speaker_id`` (if any)
    is preserved. When there is overlap, the speaker with the largest
    overlap wins and overrides any existing ID.
    """
    updated: list[Segment] = []
    for seg in segments:
        assigned = _assign_speaker(seg, turns)
        if assigned is None:
            updated.append(seg)
        else:
            updated.append(
                Segment(
                    start_ms=seg.start_ms,
                    end_ms=seg.end_ms,
                    text=seg.text,
                    speaker_id=assigned,
                )
            )
    return updated, _group_speakers(turns)
