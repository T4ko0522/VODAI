"""CLI entry point for VODAI worker."""

from __future__ import annotations

import argparse

from src.config import create_config
from src.infra.emotion import DEFAULT_EMOTION_MODEL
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

    # ASR backend selection. Speaker diarization is handled by pyannote
    # in a separate step regardless of the selected backend.
    run_parser.add_argument(
        "--asr-backend",
        choices=["voxtral", "chirp"],
        default="chirp",
        help="ASR backend to use (default: chirp)",
    )
    run_parser.add_argument(
        "--no-diarize",
        action="store_true",
        help="Skip pyannote speaker diarization (default: diarization is enabled)",
    )
    run_parser.add_argument(
        "--context-bias",
        nargs="*",
        help="Context bias terms for domain-specific vocabulary (forwarded to the ASR backend)",
    )

    # Chirp 3 (Google Cloud Speech-to-Text v2) options.
    run_parser.add_argument(
        "--chirp-project",
        default="",
        help="GCP project id (default: $GCP_PROJECT_ID)",
    )
    run_parser.add_argument(
        "--chirp-location",
        default="asia-south1",
        help="GCP region for Chirp endpoint (default: asia-south1)",
    )
    run_parser.add_argument(
        "--chirp-model",
        default="chirp_3",
        help="Chirp model id (default: chirp_3)",
    )
    run_parser.add_argument(
        "--chirp-language",
        default="ja-JP",
        help="BCP-47 language code (default: ja-JP)",
    )
    run_parser.add_argument(
        "--chirp-gcs-bucket",
        default="",
        help="GCS bucket for batch_recognize staging (required for audio > 55s)",
    )

    # Emotion detection options
    run_parser.add_argument(
        "--emotion-model",
        default=DEFAULT_EMOTION_MODEL,
        help=f"Emotion model name or local path (default: {DEFAULT_EMOTION_MODEL})",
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
        asr_backend=args.asr_backend,
        asr_context_bias=args.context_bias,
        gcp_project_id=args.chirp_project,
        chirp_location=args.chirp_location,
        chirp_model=args.chirp_model,
        chirp_language=args.chirp_language,
        chirp_gcs_bucket=args.chirp_gcs_bucket,
        diarize=not args.no_diarize,
        emotion_model=args.emotion_model,
        emotion_device=args.emotion_device,
        scene_threshold=args.scene_threshold,
        silence_db=args.silence_db,
        silence_min_duration_sec=args.silence_min_duration_sec,
    )

    return run_pipeline(config)


if __name__ == "__main__":
    raise SystemExit(main())
