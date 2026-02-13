"""Audio transcription using faster-whisper and whisperx."""

from __future__ import annotations

import sys
from typing import TYPE_CHECKING, Any

from src.utils.io import write_json

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


def _transcribe_with_faster_whisper(config: "RunnerConfig") -> dict[str, str]:
    """Transcribe using faster-whisper backend."""
    try:
        from faster_whisper import WhisperModel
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


def _transcribe_with_whisperx(config: "RunnerConfig") -> dict[str, str]:
    """Transcribe using whisperx backend with alignment."""
    try:
        import whisperx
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

    align_model, align_meta = whisperx.load_align_model(
        language_code="ja", device=config.whisper_device
    )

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


def transcribe_audio(config: "RunnerConfig") -> dict[str, str]:
    """Transcribe audio using configured backend."""
    if config.asr_backend == "whisperx":
        try:
            return _transcribe_with_whisperx(config)
        except Exception as exc:
            message = str(exc)
            is_torch_weights_only_issue = "Weights only load failed" in message
            if is_torch_weights_only_issue:
                print(
                    "warning: whisperx failed with PyTorch weights_only issue; "
                    "falling back to faster-whisper",
                    file=sys.stderr,
                )
                return _transcribe_with_faster_whisper(config)
            raise

    return _transcribe_with_faster_whisper(config)
