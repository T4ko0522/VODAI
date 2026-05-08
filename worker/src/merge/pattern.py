"""Pattern generation from analysis results."""

from __future__ import annotations

import hashlib
import json
from typing import TYPE_CHECKING

from src.utils.io import read_json, write_json

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


def build_pattern(config: RunnerConfig, duration_ms: int | None) -> dict[str, str]:
    """Build pattern summary from all analysis results."""
    transcript = read_json(config.out_dir / "transcript.json")
    shots = read_json(config.out_dir / "shots.json")
    silence = read_json(config.out_dir / "silence.json")
    events = read_json(config.out_dir / "events.json")

    silences = silence.get("silences", [])
    silence_total_ms = sum((int(s["end_ms"]) - int(s["start_ms"])) for s in silences)
    silence_ratio = (silence_total_ms / duration_ms) if duration_ms and duration_ms > 0 else 0.0

    shot_items = shots.get("shots", [])
    avg_shot_len_ms = 0.0
    if shot_items:
        avg_shot_len_ms = sum((s["end_ms"] - s["start_ms"]) for s in shot_items) / len(shot_items)

    features = {
        "silence_ratio": round(silence_ratio, 5),
        "avg_shot_len_ms": round(avg_shot_len_ms, 3),
        "shot_count": len(shot_items),
        "segment_count": len(transcript.get("segments", [])),
    }

    # Generate pattern ID from content hash
    hash_source = json.dumps(
        {
            "features": features,
            "events": events.get("events", []),
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    # 識別子用途のため衝突耐性は短縮 hash で十分。usedforsecurity=False を
    # 明示し Bandit S324 (sha1 警告) を抑制する（暗号目的ではない）。
    digest = hashlib.sha1(hash_source.encode("utf-8"), usedforsecurity=False).hexdigest()
    pattern_id = f"pat-{digest[:12]}"

    payload = {
        "pattern_id": pattern_id,
        "version": 1,
        "features": features,
        "events": events.get("events", []),
    }

    pattern_path = config.out_dir / "pattern.json"
    write_json(pattern_path, payload)

    return {"pattern": str(pattern_path)}
