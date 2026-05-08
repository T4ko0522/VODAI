"""Run Voxtral transcription on a single audio/video file and save results.

Useful for standalone ASR accuracy checks without running the full
pipeline. Voxtral's built-in diarization is always disabled and its
char-level output is re-assembled into phrase-level subtitles.

Usage:
    cd worker/
    uv run --env-file .env python scripts/transcribe_only.py <input> [--out <dir>]

The input may be a wav/mp3/flac audio file or an mp4 video (audio is
extracted via ffmpeg to 16kHz mono wav before transcription).

Writes:
    <out>/transcript.json  — full ASR result (segments, words)
    <out>/transcript.srt   — SubRip format for quick human review
    <out>/summary.txt      — per-segment text, stats
"""

from __future__ import annotations

import argparse
import json
import logging
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dataclasses import replace  # noqa: E402

from src.domain.asr import Segment, TranscriptionResult, Word  # noqa: E402
from src.infra.voxtral import VoxtralClient  # noqa: E402
from src.usecase.subtitle_assembly import AssemblyConfig, assemble_subtitles  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("transcribe_only")

_SAMPLING_RATE = 16000
_AUDIO_EXT = {".wav", ".mp3", ".flac", ".ogg", ".m4a"}


def _extract_audio(input_path: Path, out_wav: Path) -> None:
    """Extract 16kHz mono wav from any media file via ffmpeg."""
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(input_path),
        "-ac",
        "1",
        "-ar",
        str(_SAMPLING_RATE),
        "-vn",
        str(out_wav),
    ]
    logger.info("extracting audio via ffmpeg: %s", input_path.name)
    # 5 分を超える音声抽出は手元検証スクリプトの想定外。timeout で固まりを防ぐ。
    subprocess.run(cmd, check=True, timeout=300)


def _ms_to_srt_timestamp(ms: int) -> str:
    hours, rem = divmod(ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{millis:03d}"


def _segments_to_srt(segments: list[Segment]) -> str:
    lines: list[str] = []
    for i, seg in enumerate(segments, start=1):
        start = _ms_to_srt_timestamp(seg.start_ms)
        end = _ms_to_srt_timestamp(seg.end_ms)
        speaker = f"[{seg.speaker_id}] " if seg.speaker_id else ""
        lines.append(str(i))
        lines.append(f"{start} --> {end}")
        lines.append(f"{speaker}{seg.text}")
        lines.append("")
    return "\n".join(lines)


def _summary(result: TranscriptionResult) -> str:
    total_segments = len(result.segments)
    total_words = len(result.words)
    per_speaker: dict[str, list[str]] = {}
    per_speaker_time_ms: dict[str, int] = {}
    for seg in result.segments:
        key = seg.speaker_id or "(no-speaker)"
        per_speaker.setdefault(key, []).append(seg.text)
        per_speaker_time_ms[key] = per_speaker_time_ms.get(key, 0) + (seg.end_ms - seg.start_ms)

    lines = [
        f"language: {result.language}",
        f"model: {result.model}",
        f"audio_duration_sec: {result.audio_duration_sec:.2f}",
        f"segments: {total_segments}",
        f"words: {total_words}",
        f"speakers: {len(result.speakers)}",
        "",
        "--- per speaker ---",
    ]
    for key in sorted(per_speaker.keys()):
        duration_sec = per_speaker_time_ms[key] / 1000
        text = " ".join(per_speaker[key])
        lines.append(f"\n[{key}] {duration_sec:.1f}s / {len(per_speaker[key])} segments")
        lines.append(text)
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Voxtral-only transcription")
    parser.add_argument("input", help="Path to audio or video file")
    parser.add_argument(
        "--out", default=None, help="Output directory (default: <input dir>/transcribe_only)"
    )
    parser.add_argument(
        "--context-bias",
        nargs="*",
        default=None,
        help="Context bias terms for domain-specific vocabulary (max 100)",
    )
    parser.add_argument(
        "--model",
        default="voxtral-mini-latest",
        help="Voxtral model id (e.g. voxtral-mini-latest, voxtral-mini-transcribe-2507)",
    )
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    if not input_path.exists():
        print(f"ERROR: input not found: {input_path}", file=sys.stderr)
        sys.exit(1)

    out_dir = Path(args.out).resolve() if args.out else input_path.parent / "transcribe_only"
    out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as td:
        if input_path.suffix.lower() in _AUDIO_EXT:
            audio_path = input_path
        else:
            audio_path = Path(td) / "audio.wav"
            _extract_audio(input_path, audio_path)

        logger.info("transcribing: %s (model=%s)", audio_path.name, args.model)
        started = time.perf_counter()
        client = VoxtralClient(model=args.model)
        result = client.transcribe(
            audio_path=audio_path,
            diarize=False,  # Voxtral's built-in diarization is unreliable.
            context_bias=args.context_bias,
        )
        elapsed = time.perf_counter() - started
        logger.info("done in %.1fs", elapsed)

        raw_count = len(result.segments)
        assembled = assemble_subtitles(result.segments, AssemblyConfig())
        raw_words = [
            Word(start_ms=s.start_ms, end_ms=s.end_ms, text=s.text) for s in result.segments
        ]
        result = replace(result, segments=assembled, words=raw_words)
        logger.info(
            "subtitle assembly: %d char segments -> %d phrase segments",
            raw_count,
            len(result.segments),
        )

    # Persist artifacts
    transcript_path = out_dir / "transcript.json"
    transcript_path.write_text(
        json.dumps(result.to_transcript_dict(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    if result.speakers:
        speakers_path = out_dir / "speakers.json"
        speakers_path.write_text(
            json.dumps(result.to_speakers_dict(), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    srt_path = out_dir / "transcript.srt"
    srt_path.write_text(_segments_to_srt(result.segments), encoding="utf-8")

    summary_path = out_dir / "summary.txt"
    summary_path.write_text(_summary(result), encoding="utf-8")

    print(
        f"\nSegments: {len(result.segments)}  "
        f"Words: {len(result.words)}  "
        f"Speakers: {len(result.speakers)}"
    )
    print(f"Duration: {result.audio_duration_sec:.1f}s  Wall: {elapsed:.1f}s")
    print("\nArtifacts:")
    print(f"  {transcript_path}")
    print(f"  {srt_path}")
    print(f"  {summary_path}")
    if result.speakers:
        print(f"  {out_dir / 'speakers.json'}")


if __name__ == "__main__":
    main()
