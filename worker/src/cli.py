"""CLI entry point for VODAI worker."""

from __future__ import annotations

import argparse
import os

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

    # ASR options (Google Cloud Speech-to-Text v2 / Chirp 3). Chirp's
    # speaker diarization is intentionally unused — pyannote handles
    # speaker turns in a separate step.
    run_parser.add_argument(
        "--no-diarize",
        action="store_true",
        help="Skip pyannote speaker diarization (default: diarization is enabled)",
    )
    run_parser.add_argument(
        "--context-bias",
        nargs="*",
        help="Context bias phrases for domain-specific vocabulary (inline PhraseSet)",
    )
    run_parser.add_argument(
        "--chirp-location",
        default="asia-south1",
        help="Chirp 3 GCP region (default: asia-south1)",
    )
    run_parser.add_argument(
        "--chirp-model",
        default="chirp_3",
        help="Chirp model id (default: chirp_3)",
    )
    run_parser.add_argument(
        "--chirp-language",
        default="ja-JP",
        help="BCP-47 language code for transcription (default: ja-JP)",
    )
    run_parser.add_argument(
        "--chirp-project",
        default=None,
        help="GCP project id (defaults to $GCP_PROJECT_ID env var)",
    )
    run_parser.add_argument(
        "--chirp-gcs-bucket",
        default=None,
        help=(
            "GCS bucket for batch_recognize staging "
            "(defaults to $CHIRP_GCS_BUCKET env var; required for audio > ~1 min)"
        ),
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

    chirp_project = (args.chirp_project or os.environ.get("GCP_PROJECT_ID", "")).strip()
    chirp_gcs_bucket = (args.chirp_gcs_bucket or os.environ.get("CHIRP_GCS_BUCKET", "")).strip()
    huggingface_token = os.environ.get("HF_TOKEN", "").strip()

    config = create_config(
        input_file=args.input,
        out_dir=args.out,
        diarize=not args.no_diarize,
        asr_context_bias=args.context_bias,
        chirp_project_id=chirp_project,
        chirp_location=args.chirp_location,
        chirp_model=args.chirp_model,
        chirp_gcs_bucket=chirp_gcs_bucket,
        chirp_language_code=args.chirp_language,
        huggingface_token=huggingface_token,
        emotion_model=args.emotion_model,
        emotion_device=args.emotion_device,
        scene_threshold=args.scene_threshold,
        silence_db=args.silence_db,
        silence_min_duration_sec=args.silence_min_duration_sec,
    )

    return run_pipeline(config)


if __name__ == "__main__":
    raise SystemExit(main())
