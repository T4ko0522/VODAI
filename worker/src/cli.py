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

    # ASR options
    run_parser.add_argument(
        "--asr-backend",
        default="faster-whisper",
        choices=["whisperx", "faster-whisper"],
        help="ASR backend (default: faster-whisper)",
    )
    run_parser.add_argument(
        "--whisper-model",
        default="large-v3",
        help="Whisper model name (default: large-v3)",
    )
    run_parser.add_argument(
        "--whisper-device",
        default="cpu",
        choices=["cpu", "cuda"],
        help="Device for inference (default: cpu)",
    )
    run_parser.add_argument(
        "--whisper-compute-type",
        default="float32",
        help="Compute type: float32/float16/int8 (default: float32)",
    )
    run_parser.add_argument(
        "--whisper-beam-size",
        type=int,
        default=5,
        help="Beam size for faster-whisper (default: 5)",
    )
    run_parser.add_argument(
        "--whisper-temperature",
        type=float,
        default=0.0,
        help="Temperature for decoding (default: 0.0)",
    )
    run_parser.add_argument(
        "--whisper-vad-filter",
        action="store_true",
        help="Enable VAD filter",
    )
    run_parser.add_argument(
        "--whisperx-batch-size",
        type=int,
        default=4,
        help="Batch size for whisperx (default: 4)",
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
        whisper_model=args.whisper_model,
        whisper_device=args.whisper_device,
        whisper_compute_type=args.whisper_compute_type,
        whisper_beam_size=args.whisper_beam_size,
        whisper_temperature=args.whisper_temperature,
        whisper_vad_filter=args.whisper_vad_filter,
        whisperx_batch_size=args.whisperx_batch_size,
        scene_threshold=args.scene_threshold,
        silence_db=args.silence_db,
        silence_min_duration_sec=args.silence_min_duration_sec,
    )

    return run_pipeline(config)


if __name__ == "__main__":
    raise SystemExit(main())
