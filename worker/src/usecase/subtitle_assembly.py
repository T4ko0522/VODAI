"""Assemble char-level ASR segments into subtitle-friendly phrase segments.

Voxtral-mini with `diarize=False` returns word-level segments that, for
Japanese content, degenerate to single-character segments. This module
re-groups them into phrase-level subtitle segments using silence gaps
and a maximum duration cap.

Inputs may contain U+FFFD replacement characters (failures in the model's
tokenizer-to-UTF-8 decoding). They can either be dropped or replaced via
configuration.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from src.domain.asr import Segment

_FFFD = "\ufffd"


@dataclass(frozen=True)
class AssemblyConfig:
    """Parameters for subtitle assembly.

    Attributes:
        silence_gap_ms: Minimum gap between consecutive char segments to
            start a new phrase. Gaps ``>=`` this close the current phrase.
        max_duration_ms: A phrase's span (last end - first start) is kept
            at or below this ceiling; exceeding it forces a split before
            appending the next char.
        fffd_strategy: ``"drop"`` removes U+FFFD characters entirely while
            preserving surrounding text. ``"replace"`` substitutes each
            U+FFFD with ``fffd_replacement``.
        fffd_replacement: Replacement string used when
            ``fffd_strategy == "replace"``.
        max_repeat_ratio: If set, assembled phrases where a single
            character occupies at least this ratio of the text are
            discarded (typical ASR hallucination). ``None`` disables the
            filter entirely.
        repeat_min_length: The hallucination filter only applies when the
            assembled phrase is at least this many characters long.
    """

    silence_gap_ms: int = 400
    max_duration_ms: int = 5000
    fffd_strategy: Literal["drop", "replace"] = "drop"
    fffd_replacement: str = "?"
    max_repeat_ratio: float | None = 0.8
    repeat_min_length: int = 10


def _clean_text(text: str, config: AssemblyConfig) -> str:
    if config.fffd_strategy == "drop":
        return text.replace(_FFFD, "")
    return text.replace(_FFFD, config.fffd_replacement)


def _is_hallucination(text: str, config: AssemblyConfig) -> bool:
    if config.max_repeat_ratio is None:
        return False
    if len(text) < config.repeat_min_length:
        return False
    from collections import Counter

    top_char_count = Counter(text).most_common(1)[0][1]
    return top_char_count / len(text) >= config.max_repeat_ratio


def assemble_subtitles(
    segments: list[Segment],
    config: AssemblyConfig | None = None,
) -> list[Segment]:
    """Group fine-grained ASR segments into subtitle phrases.

    The input is expected to be char-level (one Japanese character per
    segment) but behaves sensibly for any granularity. Empty / whitespace
    only segments are ignored; order of input is normalised by
    ``start_ms``.
    """
    cfg = config or AssemblyConfig()

    prepared: list[tuple[Segment, str]] = []
    for seg in segments:
        cleaned = _clean_text(seg.text, cfg)
        if not cleaned.strip():
            continue
        prepared.append((seg, cleaned))

    prepared.sort(key=lambda item: item[0].start_ms)

    out: list[Segment] = []
    group: list[tuple[Segment, str]] = []

    def emit() -> None:
        if not group:
            return
        start = group[0][0].start_ms
        end = max(item[0].end_ms for item in group)
        text = "".join(item[1] for item in group)
        if _is_hallucination(text, cfg):
            return
        out.append(Segment(start_ms=start, end_ms=end, text=text))

    for item in prepared:
        seg, _ = item
        if not group:
            group.append(item)
            continue

        prev_end = group[-1][0].end_ms
        group_start = group[0][0].start_ms

        gap = seg.start_ms - prev_end
        span_after = seg.end_ms - group_start

        if gap >= cfg.silence_gap_ms or span_after > cfg.max_duration_ms:
            emit()
            group = [item]
        else:
            group.append(item)

    emit()
    return out
