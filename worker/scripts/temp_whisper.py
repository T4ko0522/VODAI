from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import random
import re
import shlex
import string
import subprocess
import sys
import time
import traceback
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal


@dataclass
class PhaseResult:
    name: str
    started_at_utc: str
    completed_at_utc: str
    duration_ms: int
    status: str
    parameters: dict[str, Any]
    artifacts: dict[str, str]
    note: str | None = None


@dataclass
class MetaState:
    run_id: str
    created_at_utc: str
    input_file: str
    command: str
    status: str = "running"
    artifacts: dict[str, str] = field(default_factory=dict)
    phases: list[PhaseResult] = field(default_factory=list)
    error: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "run_id": self.run_id,
            "created_at_utc": self.created_at_utc,
            "input_file": self.input_file,
            "command": self.command,
            "status": self.status,
            "artifacts": self.artifacts,
            "phases": [asdict(phase) for phase in self.phases],
            "error": self.error,
        }


@dataclass
class RunnerConfig:
    input_file: Path
    out_dir: Path
    asr_backend: Literal["whisperx", "faster-whisper"]
    whisper_model: str
    whisper_device: Literal["cpu", "cuda"]
    whisper_compute_type: str
    whisper_beam_size: int
    whisper_temperature: float
    whisper_vad_filter: bool
    whisperx_batch_size: int
    scene_threshold: float
    silence_db: float
    silence_min_duration_sec: float


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def generate_run_id() -> str:
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    rand = "".join(random.choices(string.ascii_lowercase + string.digits, k=6))
    return f"{stamp}-{rand}"


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def run_command(
    args: list[str],
    log_path: Path,
    timeout_sec: int,
) -> subprocess.CompletedProcess[str]:
    ensure_dir(log_path.parent)
    started = utc_now()
    command_text = " ".join(shlex.quote(arg) for arg in args)
    try:
        proc = subprocess.run(
            args,
            check=False,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )
    except FileNotFoundError as exc:
        log_path.write_text(
            f"started_at_utc={started}\ncommand={command_text}\nerror={exc}\n",
            encoding="utf-8",
        )
        raise RuntimeError(f"command not found: {args[0]}") from exc

    log_path.write_text(
        "\n".join(
            [
                f"started_at_utc={started}",
                f"completed_at_utc={utc_now()}",
                f"command={command_text}",
                f"returncode={proc.returncode}",
                "--- stdout ---",
                proc.stdout,
                "--- stderr ---",
                proc.stderr,
            ]
        ),
        encoding="utf-8",
    )
    return proc


def detect_input_duration_ms(input_file: Path, logs_dir: Path) -> int | None:
    ffprobe_log = logs_dir / "ffprobe_duration.log"
    args = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(input_file),
    ]
    proc = run_command(args=args, log_path=ffprobe_log, timeout_sec=120)
    if proc.returncode != 0:
        return None
    raw = proc.stdout.strip()
    if not raw:
        return None
    try:
        return int(float(raw) * 1000)
    except ValueError:
        return None


def parse_silence(stderr_text: str, db_threshold: float, min_duration_sec: float) -> list[dict[str, Any]]:
    start_re = re.compile(r"silence_start:\s*([0-9.]+)")
    end_re = re.compile(r"silence_end:\s*([0-9.]+)")

    starts: list[float] = []
    silences: list[dict[str, Any]] = []

    for line in stderr_text.splitlines():
        start_match = start_re.search(line)
        if start_match:
            starts.append(float(start_match.group(1)))
            continue

        end_match = end_re.search(line)
        if end_match and starts:
            start_sec = starts.pop(0)
            end_sec = float(end_match.group(1))
            silences.append(
                {
                    "start_ms": int(start_sec * 1000),
                    "end_ms": int(end_sec * 1000),
                    "db_threshold": db_threshold,
                    "min_duration_ms": int(min_duration_sec * 1000),
                }
            )

    silences.sort(key=lambda item: item["start_ms"])
    return silences


def run_phase(
    meta: MetaState,
    meta_path: Path,
    phase_name: str,
    parameters: dict[str, Any],
    work: Any,
) -> dict[str, str]:
    started_at = time.perf_counter()
    started_at_utc = utc_now()
    artifacts = work()
    completed_at_utc = utc_now()

    phase = PhaseResult(
        name=phase_name,
        started_at_utc=started_at_utc,
        completed_at_utc=completed_at_utc,
        duration_ms=int((time.perf_counter() - started_at) * 1000),
        status="completed",
        parameters=parameters,
        artifacts=artifacts,
    )
    meta.phases.append(phase)
    meta.artifacts.update(artifacts)
    write_json(meta_path, meta.to_dict())
    return artifacts


def init_run(config: RunnerConfig, run_id: str) -> tuple[MetaState, Path, Path]:
    ensure_dir(config.out_dir)
    logs_dir = config.out_dir / "logs"
    ensure_dir(logs_dir)

    placeholder_json = {
        "transcript.json": {"segments": [], "words": []},
        "shots.json": {"shots": [], "cut_points_ms": []},
        "silence.json": {"silences": []},
        "events.json": {"events": []},
        "pattern.json": {"pattern_id": "", "version": 1, "features": {}, "events": []},
    }
    for file_name, payload in placeholder_json.items():
        write_json(config.out_dir / file_name, payload)

    meta = MetaState(
        run_id=run_id,
        created_at_utc=utc_now(),
        input_file=str(config.input_file),
        command=" ".join(shlex.quote(arg) for arg in sys.argv),
    )

    meta.artifacts.update(
        {
            "meta": str(config.out_dir / "meta.json"),
            "audio": str(config.out_dir / "audio.wav"),
            "transcript": str(config.out_dir / "transcript.json"),
            "shots": str(config.out_dir / "shots.json"),
            "silence": str(config.out_dir / "silence.json"),
            "events": str(config.out_dir / "events.json"),
            "pattern": str(config.out_dir / "pattern.json"),
        }
    )

    meta_path = config.out_dir / "meta.json"
    write_json(meta_path, meta.to_dict())
    return meta, meta_path, logs_dir


def extract_audio(config: RunnerConfig, logs_dir: Path) -> dict[str, str]:
    out_audio = config.out_dir / "audio.wav"
    ffmpeg_log = logs_dir / "ffmpeg_extract_audio.log"
    proc = run_command(
        args=[
            "ffmpeg",
            "-y",
            "-i",
            str(config.input_file),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(out_audio),
        ],
        log_path=ffmpeg_log,
        timeout_sec=600,
    )
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg failed to extract audio. see logs/ffmpeg_extract_audio.log")
    return {"audio": str(out_audio), "phase1_log": str(ffmpeg_log)}


def transcribe_audio_with_faster_whisper(config: RunnerConfig) -> dict[str, str]:
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError as exc:
        raise RuntimeError("faster-whisper is not installed") from exc

    model = WhisperModel(
        config.whisper_model,
        device=config.whisper_device,
        compute_type=config.whisper_compute_type,
    )
    segments_iter, info = model.transcribe(
        str(config.out_dir / "audio.wav"),
        language="ja",
        beam_size=config.whisper_beam_size,
        temperature=config.whisper_temperature,
        word_timestamps=True,
        vad_filter=config.whisper_vad_filter,
    )

    segments_out: list[dict[str, Any]] = []
    words_out: list[dict[str, Any]] = []
    for segment in segments_iter:
        segment_obj = {
            "start_ms": int(segment.start * 1000),
            "end_ms": int(segment.end * 1000),
            "text": segment.text.strip(),
        }
        if segment_obj["start_ms"] > segment_obj["end_ms"]:
            segment_obj["end_ms"] = segment_obj["start_ms"]
        segments_out.append(segment_obj)

        if segment.words:
            for word in segment.words:
                words_out.append(
                    {
                        "start_ms": int(word.start * 1000),
                        "end_ms": int(word.end * 1000),
                        "word": word.word,
                        "probability": word.probability,
                    }
                )

    payload = {
        "language": info.language,
        "duration_ms": int((info.duration or 0.0) * 1000),
        "segments": segments_out,
        "words": words_out,
    }
    transcript_path = config.out_dir / "transcript.json"
    write_json(transcript_path, payload)
    return {"transcript": str(transcript_path)}


def transcribe_audio_with_whisperx(config: RunnerConfig) -> dict[str, str]:
    try:
        import whisperx  # type: ignore
    except ImportError as exc:
        raise RuntimeError("whisperx is not installed") from exc

    audio = whisperx.load_audio(str(config.out_dir / "audio.wav"))
    model = whisperx.load_model(
        config.whisper_model,
        config.whisper_device,
        compute_type=config.whisper_compute_type,
        language="ja",
    )
    transcribe_result = model.transcribe(
        audio,
        batch_size=config.whisperx_batch_size,
        language="ja",
    )

    align_model, align_meta = whisperx.load_align_model(language_code="ja", device=config.whisper_device)
    aligned = whisperx.align(
        transcribe_result["segments"],
        align_model,
        align_meta,
        audio,
        config.whisper_device,
        return_char_alignments=False,
    )

    segments_out: list[dict[str, Any]] = []
    words_out: list[dict[str, Any]] = []
    for segment in aligned.get("segments", []):
        start_ms = int(float(segment.get("start", 0.0)) * 1000)
        end_ms = int(float(segment.get("end", 0.0)) * 1000)
        if start_ms > end_ms:
            end_ms = start_ms
        segments_out.append(
            {
                "start_ms": start_ms,
                "end_ms": end_ms,
                "text": str(segment.get("text", "")).strip(),
            }
        )

    for word in aligned.get("word_segments", []):
        start = word.get("start")
        end = word.get("end")
        if start is None or end is None:
            continue
        start_ms = int(float(start) * 1000)
        end_ms = int(float(end) * 1000)
        if start_ms > end_ms:
            end_ms = start_ms
        words_out.append(
            {
                "start_ms": start_ms,
                "end_ms": end_ms,
                "word": str(word.get("word", "")),
                "probability": float(word.get("score", 0.0)),
            }
        )

    payload = {
        "language": "ja",
        "duration_ms": int(float(transcribe_result.get("duration", 0.0)) * 1000),
        "segments": segments_out,
        "words": words_out,
    }
    transcript_path = config.out_dir / "transcript.json"
    write_json(transcript_path, payload)
    return {"transcript": str(transcript_path)}


def transcribe_audio(config: RunnerConfig) -> dict[str, str]:
    if config.asr_backend == "whisperx":
        try:
            return transcribe_audio_with_whisperx(config)
        except Exception as exc:
            message = str(exc)
            is_torch_weights_only_issue = "Weights only load failed" in message
            if is_torch_weights_only_issue:
                print(
                    "warning: whisperx failed with PyTorch weights_only issue; "
                    "falling back to faster-whisper",
                    file=sys.stderr,
                )
                return transcribe_audio_with_faster_whisper(config)
            raise
    return transcribe_audio_with_faster_whisper(config)


def detect_shots(config: RunnerConfig, input_duration_ms: int | None) -> dict[str, str]:
    try:
        from scenedetect import SceneManager, open_video  # type: ignore
        from scenedetect.detectors import ContentDetector  # type: ignore
    except ImportError as exc:
        # Fallback: if scene detection dependencies are missing, emit one full-length shot.
        end_ms = input_duration_ms if input_duration_ms and input_duration_ms > 0 else 0
        payload = {
            "detector": "fallback_single_shot",
            "threshold": config.scene_threshold,
            "shots": [{"start_ms": 0, "end_ms": end_ms}],
            "cut_points_ms": [0],
        }
        shots_path = config.out_dir / "shots.json"
        write_json(shots_path, payload)
        return {"shots": str(shots_path), "shots_warning": f"{type(exc).__name__}: {exc}"}

    video = open_video(str(config.input_file))
    manager = SceneManager()
    manager.add_detector(ContentDetector(threshold=config.scene_threshold))
    manager.detect_scenes(video=video)

    scene_list = manager.get_scene_list()
    shots: list[dict[str, int]] = []
    cut_points_ms: list[int] = []
    for start, end in scene_list:
        start_ms = int(start.get_seconds() * 1000)
        end_ms = int(end.get_seconds() * 1000)
        shots.append({"start_ms": start_ms, "end_ms": end_ms})
        cut_points_ms.append(start_ms)

    cut_points_ms = sorted(set(cut_points_ms))
    payload = {
        "detector": "content",
        "threshold": config.scene_threshold,
        "shots": shots,
        "cut_points_ms": cut_points_ms,
    }
    shots_path = config.out_dir / "shots.json"
    write_json(shots_path, payload)
    return {"shots": str(shots_path)}


def detect_silence(config: RunnerConfig, logs_dir: Path) -> dict[str, str]:
    silence_log = logs_dir / "ffmpeg_silencedetect.log"
    db_text = f"{config.silence_db}dB"
    filter_spec = f"silencedetect=noise={db_text}:d={config.silence_min_duration_sec}"
    proc = run_command(
        args=[
            "ffmpeg",
            "-i",
            str(config.out_dir / "audio.wav"),
            "-af",
            filter_spec,
            "-f",
            "null",
            "-",
        ],
        log_path=silence_log,
        timeout_sec=600,
    )
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg silencedetect failed. see logs/ffmpeg_silencedetect.log")

    silences = parse_silence(
        stderr_text=proc.stderr,
        db_threshold=config.silence_db,
        min_duration_sec=config.silence_min_duration_sec,
    )
    payload = {"silences": silences}
    silence_path = config.out_dir / "silence.json"
    write_json(silence_path, payload)
    return {"silence": str(silence_path), "phase4_log": str(silence_log)}


def build_events(config: RunnerConfig) -> dict[str, str]:
    transcript = read_json(config.out_dir / "transcript.json")
    shots = read_json(config.out_dir / "shots.json")
    silence = read_json(config.out_dir / "silence.json")

    events: list[dict[str, Any]] = []
    for interval in silence.get("silences", []):
        duration = interval["end_ms"] - interval["start_ms"]
        if duration >= 700:
            events.append(
                {
                    "type": "trim_silence",
                    "start_ms": interval["start_ms"],
                    "end_ms": interval["end_ms"],
                    "params": {"min_trim_ms": 700},
                }
            )

    trigger_points = set()
    for shot in shots.get("shots", []):
        trigger_points.add(int(shot["start_ms"]))
    for segment in transcript.get("segments", []):
        trigger_points.add(int(segment["start_ms"]))

    for point in sorted(trigger_points):
        events.append(
            {
                "type": "sfx",
                "start_ms": point,
                "params": {"name": "cut_soft", "gain_db": -6.0},
            }
        )

    events.sort(key=lambda item: (item["start_ms"], item["type"], item.get("end_ms", item["start_ms"])))
    payload = {"events": events}
    events_path = config.out_dir / "events.json"
    write_json(events_path, payload)
    return {"events": str(events_path)}


def build_pattern(config: RunnerConfig, duration_ms: int | None) -> dict[str, str]:
    transcript = read_json(config.out_dir / "transcript.json")
    shots = read_json(config.out_dir / "shots.json")
    silence = read_json(config.out_dir / "silence.json")
    events = read_json(config.out_dir / "events.json")

    total_words = len(transcript.get("words", []))
    total_minutes = (duration_ms / 60000) if duration_ms and duration_ms > 0 else 0.0
    wpm = (total_words / total_minutes) if total_minutes > 0 else 0.0

    silences = silence.get("silences", [])
    silence_total_ms = sum((int(s["end_ms"]) - int(s["start_ms"])) for s in silences)
    silence_ratio = (silence_total_ms / duration_ms) if duration_ms and duration_ms > 0 else 0.0

    shot_items = shots.get("shots", [])
    avg_shot_len_ms = 0.0
    if shot_items:
        avg_shot_len_ms = sum((s["end_ms"] - s["start_ms"]) for s in shot_items) / len(shot_items)

    features = {
        "wpm": round(wpm, 3),
        "silence_ratio": round(silence_ratio, 5),
        "avg_shot_len_ms": round(avg_shot_len_ms, 3),
        "shot_count": len(shot_items),
        "segment_count": len(transcript.get("segments", [])),
    }

    hash_source = json.dumps(
        {
            "features": features,
            "events": events.get("events", []),
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    pattern_id = f"pat-{hashlib.sha1(hash_source.encode('utf-8')).hexdigest()[:12]}"

    payload = {
        "pattern_id": pattern_id,
        "version": 1,
        "features": features,
        "events": events.get("events", []),
    }
    pattern_path = config.out_dir / "pattern.json"
    write_json(pattern_path, payload)
    return {"pattern": str(pattern_path)}


def write_error_log(
    logs_dir: Path,
    config: RunnerConfig,
    phase_name: str,
    exc: Exception,
) -> str:
    error_path = logs_dir / "error.log"
    reason = str(exc)
    if "not installed" in reason:
        cause = "required dependency is missing"
    elif "command not found" in reason:
        cause = "ffmpeg or ffprobe may not be installed or not in PATH"
    else:
        cause = "check phase logs for details"

    payload = "\n".join(
        [
            f"time_utc={utc_now()}",
            f"phase={phase_name}",
            f"input_file={config.input_file}",
            f"command={' '.join(shlex.quote(arg) for arg in sys.argv)}",
            f"estimated_cause={cause}",
            f"error={reason}",
            "traceback:",
            traceback.format_exc(),
        ]
    )
    error_path.write_text(payload, encoding="utf-8")
    return str(error_path)


def run_pipeline(config: RunnerConfig) -> int:
    input_resolved = config.input_file.resolve()
    if not input_resolved.exists() or not input_resolved.is_file():
        print(f"input file not found: {config.input_file}", file=sys.stderr)
        return 2
    config.input_file = input_resolved

    run_id = config.out_dir.name if config.out_dir.name else generate_run_id()
    meta, meta_path, logs_dir = init_run(config=config, run_id=run_id)

    input_duration_ms = detect_input_duration_ms(config.input_file, logs_dir)

    current_phase_name = "unknown"

    try:
        current_phase_name = "phase1_extract_audio"
        run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"format": "wav", "sample_rate": 16000, "channels": 1},
            work=lambda: extract_audio(config, logs_dir),
        )

        current_phase_name = "phase2_transcript"
        run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "backend": config.asr_backend,
                "model": config.whisper_model,
                "device": config.whisper_device,
                "compute_type": config.whisper_compute_type,
                "language": "ja",
                "beam_size": config.whisper_beam_size,
                "temperature": config.whisper_temperature,
                "vad_filter": config.whisper_vad_filter,
                "batch_size": config.whisperx_batch_size,
            },
            work=lambda: transcribe_audio(config),
        )

        current_phase_name = "phase3_shots"
        run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"detector": "content", "threshold": config.scene_threshold},
            work=lambda: detect_shots(config, input_duration_ms),
        )

        current_phase_name = "phase4_silence"
        run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={
                "db_threshold": config.silence_db,
                "min_duration_sec": config.silence_min_duration_sec,
            },
            work=lambda: detect_silence(config, logs_dir),
        )

        current_phase_name = "phase5_events"
        run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"rules": ["trim_silence", "sfx"], "deterministic": True},
            work=lambda: build_events(config),
        )

        current_phase_name = "phase6_pattern"
        run_phase(
            meta=meta,
            meta_path=meta_path,
            phase_name=current_phase_name,
            parameters={"version": 1, "feature_keys": ["wpm", "silence_ratio", "avg_shot_len_ms"]},
            work=lambda: build_pattern(config, input_duration_ms),
        )

        meta.status = "completed"
        write_json(meta_path, meta.to_dict())
        print(f"completed: {meta_path}")
        return 0
    except Exception as exc:
        phase_name = current_phase_name
        error_log = write_error_log(logs_dir=logs_dir, config=config, phase_name=phase_name, exc=exc)
        meta.status = "failed"
        meta.error = {
            "phase": phase_name,
            "message": str(exc),
            "error_log": error_log,
            "occurred_at_utc": utc_now(),
        }
        write_json(meta_path, meta.to_dict())
        print(f"failed: {meta_path}", file=sys.stderr)
        return 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="VODAI POC one-shot pipeline")
    subparsers = parser.add_subparsers(dest="command", required=True)

    run_parser = subparsers.add_parser("run", help="run all phases")
    run_parser.add_argument("--input", required=True, help="path to input mp4")
    run_parser.add_argument("--out", required=False, help="output run directory (e.g. runs/<run_id>)")
    run_parser.add_argument(
        "--asr-backend",
        default="faster-whisper",
        choices=["whisperx", "faster-whisper"],
        help="ASR backend for transcription (default: faster-whisper for broader compatibility)",
    )
    run_parser.add_argument("--whisper-model", default="large-v3", help="ASR model size/name")
    run_parser.add_argument("--whisper-device", default="cpu", choices=["cpu", "cuda"], help="device")
    run_parser.add_argument(
        "--whisper-compute-type",
        default="float32",
        help="compute type: float32/float16/int8 depending on hardware",
    )
    run_parser.add_argument("--whisper-beam-size", type=int, default=5, help="beam size for faster-whisper")
    run_parser.add_argument("--whisper-temperature", type=float, default=0.0, help="temperature for decoding")
    run_parser.add_argument("--whisper-vad-filter", action="store_true", help="enable VAD filter")
    run_parser.add_argument("--whisperx-batch-size", type=int, default=4, help="batch size for whisperx")
    run_parser.add_argument("--scene-threshold", type=float, default=27.0, help="PySceneDetect threshold")
    run_parser.add_argument("--silence-db", type=float, default=-35.0, help="silencedetect dB")
    run_parser.add_argument(
        "--silence-min-duration-sec",
        type=float,
        default=0.4,
        help="silencedetect minimum silence duration in seconds",
    )

    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.command != "run":
        return 2

    if args.out:
        out_dir = Path(args.out).resolve()
    else:
        out_dir = (Path("runs") / generate_run_id()).resolve()

    config = RunnerConfig(
        input_file=Path(args.input),
        out_dir=out_dir,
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
