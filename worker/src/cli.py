"""CLI entry point for VODAI worker."""

from __future__ import annotations

import argparse

from src.config import create_config
from src.pipeline.runner import run_pipeline


def parse_args() -> argparse.Namespace:
    """Parse command line arguments."""
    parser = argparse.ArgumentParser(description="VODAI Worker - AI video analysis pipeline")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # Run command
    run_parser = subparsers.add_parser("run", help="Run the analysis pipeline")
    run_parser.add_argument("--input", required=True, help="Path to input video file")
    run_parser.add_argument(
        "--out",
        required=False,
        help="Output directory (default: runs/<run_id>)",
    )

    # ASR options (Voxtral)
    # Default is diarize=False because Voxtral's built-in diarization is
    # unreliable for Japanese gaming / overlapping-speech audio, and the
    # word-level output assembles cleanly into subtitles via
    # src.usecase.subtitle_assembly. Turn it back on with --diarize if the
    # input is a single-speaker, studio-like recording.
    run_parser.add_argument(
        "--diarize",
        action="store_true",
        help="Enable Voxtral speaker diarization (default: off)",
    )
    run_parser.add_argument(
        "--context-bias",
        nargs="*",
        help="Context bias terms for domain-specific vocabulary (max 100)",
    )

    # Emotion detection options
    run_parser.add_argument(
        "--emotion-model",
        default="audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim",
        help="Emotion model name or local path (default: audeering base model)",
    )
    run_parser.add_argument(
        "--emotion-device",
        default="cpu",
        choices=["cpu", "cuda"],
        help="Device for emotion inference (default: cpu)",
    )

    # Scene detection options
    run_parser.add_argument(
        "--scene-threshold",
        type=float,
        default=27.0,
        help="Scene detection threshold (default: 27.0)",
    )

    # Silence detection options
    run_parser.add_argument(
        "--silence-db",
        type=float,
        default=-35.0,
        help="Silence detection threshold in dB (default: -35.0)",
    )
    run_parser.add_argument(
        "--silence-min-duration-sec",
        type=float,
        default=0.4,
        help="Minimum silence duration in seconds (default: 0.4)",
    )

    return parser.parse_args()


def main() -> int:
    """Main entry point."""
    args = parse_args()

    if args.command != "run":
        return 2

    config = create_config(
        input_file=args.input,
        out_dir=args.out,
        voxtral_diarize=args.diarize,
        voxtral_context_bias=args.context_bias,
        emotion_model=args.emotion_model,
        emotion_device=args.emotion_device,
        scene_threshold=args.scene_threshold,
        silence_db=args.silence_db,
        silence_min_duration_sec=args.silence_min_duration_sec,
    )

    return run_pipeline(config)


if __name__ == "__main__":
    raise SystemExit(main())
