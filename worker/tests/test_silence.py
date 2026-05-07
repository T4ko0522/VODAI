"""Tests for audio.silence.parse_silence (pure parser, no ffmpeg)."""

from __future__ import annotations

from src.audio.silence import parse_silence


def test_parses_paired_start_end_lines() -> None:
    stderr = "\n".join(
        [
            "[silencedetect @ 0x1] silence_start: 1.234",
            "[silencedetect @ 0x1] silence_end: 2.5 | silence_duration: 1.266",
            "[silencedetect @ 0x1] silence_start: 5.0",
            "[silencedetect @ 0x1] silence_end: 6.5 | silence_duration: 1.5",
        ]
    )
    silences = parse_silence(stderr, db_threshold=-30.0, min_duration_sec=0.4)
    assert silences == [
        {
            "start_ms": 1234,
            "end_ms": 2500,
            "db_threshold": -30.0,
            "min_duration_ms": 400,
        },
        {
            "start_ms": 5000,
            "end_ms": 6500,
            "db_threshold": -30.0,
            "min_duration_ms": 400,
        },
    ]


def test_dangling_start_without_end_is_ignored() -> None:
    stderr = "silence_start: 1.0\n(no end line)\n"
    assert parse_silence(stderr, db_threshold=-30.0, min_duration_sec=0.4) == []


def test_dangling_end_without_start_is_ignored() -> None:
    stderr = "silence_end: 5.0 | silence_duration: 1.0\n"
    assert parse_silence(stderr, db_threshold=-30.0, min_duration_sec=0.4) == []


def test_unrelated_lines_are_skipped() -> None:
    stderr = "frame=  120 fps=30\nsize=1024\n[ignore me]\n"
    assert parse_silence(stderr, db_threshold=-30.0, min_duration_sec=0.4) == []


def test_results_are_sorted_by_start_ms() -> None:
    # parse_silence pairs by FIFO and sorts defensively, so even if input is
    # interleaved out-of-order the output stays sorted by start_ms.
    stderr = "\n".join(
        [
            "silence_start: 5.0",
            "silence_end: 6.0",
            "silence_start: 1.0",
            "silence_end: 2.0",
        ]
    )
    silences = parse_silence(stderr, db_threshold=-30.0, min_duration_sec=0.4)
    assert [s["start_ms"] for s in silences] == [1000, 5000]


def test_threshold_and_min_duration_propagate_per_entry() -> None:
    stderr = "silence_start: 0.5\nsilence_end: 1.0\n"
    [entry] = parse_silence(stderr, db_threshold=-22.5, min_duration_sec=0.75)
    assert entry["db_threshold"] == -22.5
    assert entry["min_duration_ms"] == 750
