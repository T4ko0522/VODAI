"""Speaker diarization using whisperx + pyannote.

NOTE: This module is a placeholder for future implementation.
Speaker diarization requires:
- Hugging Face token with pyannote access
- GPU recommended for performance

See docs/voice-recognition-system.md for design details.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


def diarize_audio(config: "RunnerConfig") -> dict[str, Any]:
    """Perform speaker diarization on audio.

    TODO: Implement using whisperx + pyannote.

    Expected output format:
    {
        "speakers": [
            {
                "speaker_id": "spk_0",
                "turns": [
                    {"start_ms": 0, "end_ms": 5000, "confidence": 0.95},
                    ...
                ]
            },
            ...
        ]
    }
    """
    raise NotImplementedError("Speaker diarization not yet implemented")
