"""Scene detection using scenedetect."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from src.utils.io import write_json

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig

logger = logging.getLogger(__name__)


def detect_shots(config: RunnerConfig, input_duration_ms: int | None) -> dict[str, str]:
    """Detect scene cuts in video."""
    try:
        from scenedetect import SceneManager, open_video
        from scenedetect.detectors import ContentDetector
    except ImportError as exc:
        # Fallback: scenedetect 依存が無い環境でも 1 ショットだけ出力して
        # 後段が止まらないようにする。ただし運用者が気付けるよう
        # Warning でログを残し、shots_warning フィールドにも残す。
        logger.warning(
            "scenedetect import failed; falling back to single-shot output: %s",
            exc,
        )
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
