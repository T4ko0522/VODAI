"""Run Google Cloud Speech-to-Text v2 (Chirp 3) on a single audio/video file.

Mirrors ``scripts/transcribe_only.py`` so that Voxtral vs Chirp 3 accuracy
can be compared head-to-head on the same source material.

Usage:
    cd worker/
    uv run --env-file .env python scripts/transcribe_chirp.py <input> [--out <dir>]

Required environment variables:
    GOOGLE_APPLICATION_CREDENTIALS — GCP service account JSON key path
    GCP_PROJECT_ID                 — target GCP project id

Optional:
    CHIRP_LOCATION, CHIRP_MODEL, CHIRP_LANGUAGE_CODE, CHIRP_GCS_BUCKET
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.domain.asr import Segment, TranscriptionResult  # noqa: E402
from src.infra.chirp import ChirpClient  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("transcribe_chirp")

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
    lines = [
        f"language: {result.language}",
        f"model: {result.model}",
        f"audio_duration_sec: {result.audio_duration_sec:.2f}",
        f"segments: {len(result.segments)}",
        f"words: {len(result.words)}",
        "",
        "--- full text ---",
        " ".join(seg.text for seg in result.segments),
    ]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Chirp 3 transcription PoC")
    parser.add_argument("input", help="Path to audio or video file")
    parser.add_argument(
        "--out", default=None, help="Output directory (default: <input dir>/transcribe_chirp)"
    )
    parser.add_argument(
        "--context-bias",
        nargs="*",
        default=None,
        help="Context bias phrases (inline PhraseSet, boost=10)",
    )
    parser.add_argument(
        "--location",
        default=os.environ.get("CHIRP_LOCATION", "asia-south1"),
        help="GCP region (default: $CHIRP_LOCATION or asia-south1)",
    )
    parser.add_argument(
        "--model",
        default=os.environ.get("CHIRP_MODEL", "chirp_3"),
        help="Chirp model id (default: $CHIRP_MODEL or chirp_3)",
    )
    parser.add_argument(
        "--language",
        default=os.environ.get("CHIRP_LANGUAGE_CODE", "ja-JP"),
        help="BCP-47 language code (default: $CHIRP_LANGUAGE_CODE or ja-JP)",
    )
    parser.add_argument(
        "--gcs-bucket",
        default=os.environ.get("CHIRP_GCS_BUCKET", ""),
        help="GCS bucket for batch staging (needed for audio > 1 minute)",
    )
    args = parser.parse_args()

    project_id = os.environ.get("GCP_PROJECT_ID", "").strip()
    if not project_id:
        print("ERROR: GCP_PROJECT_ID env var is required", file=sys.stderr)
        sys.exit(1)
    if not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "").strip():
        print(
            "ERROR: GOOGLE_APPLICATION_CREDENTIALS env var is required "
            "(path to service account JSON key)",
            file=sys.stderr,
        )
        sys.exit(1)

    input_path = Path(args.input).resolve()
    if not input_path.exists():
        print(f"ERROR: input not found: {input_path}", file=sys.stderr)
        sys.exit(1)

    out_dir = Path(args.out).resolve() if args.out else input_path.parent / "transcribe_chirp"
    out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as td:
        if input_path.suffix.lower() in _AUDIO_EXT and input_path.suffix.lower() == ".wav":
            audio_path = input_path
        else:
            audio_path = Path(td) / "audio.wav"
            _extract_audio(input_path, audio_path)

        logger.info(
            "transcribing: %s (model=%s location=%s language=%s)",
            audio_path.name,
            args.model,
            args.location,
            args.language,
        )
        started = time.perf_counter()
        client = ChirpClient(
            project_id=project_id,
            location=args.location,
            model=args.model,
            language_code=args.language,
            gcs_bucket=args.gcs_bucket,
        )
        result = client.transcribe(
            audio_path=audio_path,
            context_bias=args.context_bias,
        )
        elapsed = time.perf_counter() - started
        logger.info("done in %.1fs", elapsed)

    transcript_path = out_dir / "transcript.json"
    transcript_path.write_text(
        json.dumps(result.to_transcript_dict(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    srt_path = out_dir / "transcript.srt"
    srt_path.write_text(_segments_to_srt(result.segments), encoding="utf-8")

    summary_path = out_dir / "summary.txt"
    summary_path.write_text(_summary(result), encoding="utf-8")

    print(f"\nSegments: {len(result.segments)}  Words: {len(result.words)}")
    print(f"Duration: {result.audio_duration_sec:.1f}s  Wall: {elapsed:.1f}s")
    print("\nArtifacts:")
    print(f"  {transcript_path}")
    print(f"  {srt_path}")
    print(f"  {summary_path}")


if __name__ == "__main__":
    main()
