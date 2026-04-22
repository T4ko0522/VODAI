"""Tests for subtitle_assembly: char-level ASR segments -> phrase segments."""

from __future__ import annotations

from src.domain.asr import Segment
from src.usecase.subtitle_assembly import AssemblyConfig, assemble_subtitles


def _seg(start_ms: int, end_ms: int, text: str) -> Segment:
    return Segment(start_ms=start_ms, end_ms=end_ms, text=text)


class TestBasicAssembly:
    def test_empty_input(self) -> None:
        assert assemble_subtitles([]) == []

    def test_single_char(self) -> None:
        out = assemble_subtitles([_seg(100, 200, "あ")])
        assert len(out) == 1
        assert out[0].text == "あ"
        assert out[0].start_ms == 100
        assert out[0].end_ms == 200

    def test_contiguous_chars_merge(self) -> None:
        segs = [
            _seg(100, 150, "こ"),
            _seg(150, 200, "ん"),
            _seg(200, 300, "に"),
            _seg(300, 400, "ち"),
            _seg(400, 500, "は"),
        ]
        out = assemble_subtitles(segs, config=AssemblyConfig(silence_gap_ms=200))
        assert len(out) == 1
        assert out[0].text == "こんにちは"
        assert out[0].start_ms == 100
        assert out[0].end_ms == 500

    def test_joins_without_spaces(self) -> None:
        segs = [_seg(0, 10, "あ"), _seg(10, 20, "い"), _seg(20, 30, "う")]
        out = assemble_subtitles(segs)
        assert out[0].text == "あいう"


class TestGapSplitting:
    def test_gap_above_threshold_splits(self) -> None:
        segs = [
            _seg(0, 100, "お"),
            _seg(100, 200, "は"),
            _seg(200, 300, "よ"),
            # gap 500ms -> split
            _seg(800, 900, "う"),
            _seg(900, 1000, "ん"),
        ]
        out = assemble_subtitles(segs, config=AssemblyConfig(silence_gap_ms=400))
        assert len(out) == 2
        assert out[0].text == "おはよ"
        assert out[1].text == "うん"

    def test_gap_equals_threshold_splits(self) -> None:
        segs = [
            _seg(0, 100, "あ"),
            # gap 400ms -> split (>=)
            _seg(500, 600, "い"),
        ]
        out = assemble_subtitles(segs, config=AssemblyConfig(silence_gap_ms=400))
        assert len(out) == 2


class TestMaxDuration:
    def test_max_duration_forces_split(self) -> None:
        # 10 chars at 1000ms intervals, no gaps -> would be 1 group, but max_duration=5000
        segs = [_seg(i * 1000, i * 1000 + 10, f"x{i}") for i in range(10)]
        out = assemble_subtitles(
            segs, config=AssemblyConfig(silence_gap_ms=10_000, max_duration_ms=5000)
        )
        # 10 chars spanning 0ms-9010ms with max_duration=5000 -> 2 groups
        assert len(out) >= 2
        for seg in out:
            assert seg.end_ms - seg.start_ms <= 5000 + 100  # small tolerance for last char


class TestFFFDHandling:
    def test_fffd_char_filtered_by_default(self) -> None:
        segs = [
            _seg(0, 10, "こ"),
            _seg(10, 20, "\ufffd"),
            _seg(20, 30, "ん"),
            _seg(30, 40, "に"),
            _seg(40, 50, "ち"),
            _seg(50, 60, "は"),
        ]
        out = assemble_subtitles(segs)
        assert len(out) == 1
        assert out[0].text == "こんにちは"  # FFFD dropped, surrounding preserved

    def test_fffd_char_replaced_when_configured(self) -> None:
        segs = [
            _seg(0, 10, "こ"),
            _seg(10, 20, "\ufffd"),
            _seg(20, 30, "ん"),
        ]
        out = assemble_subtitles(
            segs, config=AssemblyConfig(fffd_strategy="replace", fffd_replacement="?")
        )
        assert out[0].text == "こ?ん"

    def test_fffd_within_text_dropped(self) -> None:
        # A single segment whose text contains FFFD among other chars
        segs = [_seg(0, 50, "こ\ufffdん")]
        out = assemble_subtitles(segs)
        assert out[0].text == "こん"


class TestEmptyAndWhitespace:
    def test_empty_text_skipped(self) -> None:
        segs = [
            _seg(0, 10, "あ"),
            _seg(10, 20, ""),
            _seg(20, 30, "い"),
        ]
        out = assemble_subtitles(segs)
        assert out[0].text == "あい"

    def test_whitespace_only_skipped(self) -> None:
        segs = [
            _seg(0, 10, "あ"),
            _seg(10, 20, "   "),
            _seg(20, 30, "い"),
        ]
        out = assemble_subtitles(segs)
        assert out[0].text == "あい"


class TestOrderingAndInvariants:
    def test_unsorted_input_is_sorted_by_start(self) -> None:
        segs = [
            _seg(20, 30, "に"),
            _seg(0, 10, "こ"),
            _seg(10, 20, "ん"),
        ]
        out = assemble_subtitles(segs)
        assert out[0].text == "こんに"

    def test_all_fffd_yields_empty(self) -> None:
        segs = [_seg(0, 10, "\ufffd"), _seg(10, 20, "\ufffd")]
        out = assemble_subtitles(segs)
        assert out == []


class TestHallucinationFilter:
    def test_highly_repetitive_segment_dropped(self) -> None:
        # Simulate char-level output where one char repeats many times
        segs = [_seg(i * 5, i * 5 + 5, "は") for i in range(50)]
        out = assemble_subtitles(segs)
        # With default repeat threshold, the assembled "は"*50 should be dropped
        assert len(out) == 0

    def test_repetitive_segment_kept_when_below_min_length(self) -> None:
        # Short repetitions (< repeat_min_length) are kept
        segs = [_seg(0, 5, "は"), _seg(5, 10, "は"), _seg(10, 15, "は")]
        out = assemble_subtitles(
            segs,
            config=AssemblyConfig(repeat_min_length=10),
        )
        assert len(out) == 1
        assert out[0].text == "ははは"

    def test_varied_text_not_dropped(self) -> None:
        # Even long text is kept if it's varied (low repeat ratio)
        text = "こんにちはこんにちはこんにちはこんにちは"
        segs = [_seg(i * 5, i * 5 + 5, ch) for i, ch in enumerate(text)]
        out = assemble_subtitles(segs)
        assert len(out) == 1
        assert out[0].text == text

    def test_repeat_ratio_boundary(self) -> None:
        # 9 of "は" + 1 of "い" = 90% repeat -> dropped at default (0.8)
        segs = [_seg(i * 5, i * 5 + 5, "は") for i in range(9)]
        segs.append(_seg(45, 50, "い"))
        out = assemble_subtitles(segs)
        assert len(out) == 0

    def test_disable_hallucination_filter(self) -> None:
        segs = [_seg(i * 5, i * 5 + 5, "は") for i in range(50)]
        out = assemble_subtitles(segs, config=AssemblyConfig(max_repeat_ratio=None))
        assert len(out) == 1
        assert out[0].text == "は" * 50

    def test_hallucination_check_does_not_prevent_other_groups(self) -> None:
        # Group 1: hallucination (should be dropped)
        g1 = [_seg(i * 5, i * 5 + 5, "は") for i in range(30)]
        # gap > 400ms to force new group
        g2 = [_seg(1000 + i * 5, 1000 + i * 5 + 5, ch) for i, ch in enumerate("こんにちは")]
        out = assemble_subtitles(g1 + g2)
        assert len(out) == 1
        assert out[0].text == "こんにちは"
