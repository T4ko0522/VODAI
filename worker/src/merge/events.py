"""Event generation from analysis results."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from src.utils.io import read_json, write_json

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


def build_events(config: "RunnerConfig") -> dict[str, str]:
    """Build edit events from transcript, shots, and silence data."""
    transcript = read_json(config.out_dir / "transcript.json")
    shots = read_json(config.out_dir / "shots.json")
    silence = read_json(config.out_dir / "silence.json")

    events: list[dict[str, Any]] = []

    # Generate trim events for long silences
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

    # Generate SFX events at trigger points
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

    # Sort events by time
    events.sort(
        key=lambda item: (item["start_ms"], item["type"], item.get("end_ms", item["start_ms"]))
    )

    payload = {"events": events}
    events_path = config.out_dir / "events.json"
    write_json(events_path, payload)

    return {"events": str(events_path)}
