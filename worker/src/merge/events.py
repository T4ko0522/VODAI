"""Event generation from analysis results."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from src.utils.io import read_json, write_json

if TYPE_CHECKING:
    from src.pipeline.types import RunnerConfig


# trim_silence イベントを生成する閾値 [ms]。
# detect_silence は ffmpeg silencedetect の `min_duration_sec` (デフォルト 0.4s)
# 以上の無音区間を検出するが、編集として「カット候補」になるのはもっと長い
# 沈黙のみ。実運用で 0.7s 以上の沈黙のみをトリム提案するため、ここで二重に
# 絞り込む。silence_min_duration_sec を 0.7s 以上に上げれば本定数は同値か
# 不要になる。
_TRIM_SILENCE_MIN_MS = 700


def build_events(config: RunnerConfig) -> dict[str, str]:
    """Build edit events from transcript, shots, and silence data."""
    transcript = read_json(config.out_dir / "transcript.json")
    shots = read_json(config.out_dir / "shots.json")
    silence = read_json(config.out_dir / "silence.json")

    events: list[dict[str, Any]] = []

    # Generate trim events for long silences
    for interval in silence.get("silences", []):
        duration = interval["end_ms"] - interval["start_ms"]
        if duration >= _TRIM_SILENCE_MIN_MS:
            events.append(
                {
                    "type": "trim_silence",
                    "start_ms": interval["start_ms"],
                    "end_ms": interval["end_ms"],
                    "params": {"min_trim_ms": _TRIM_SILENCE_MIN_MS},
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

    # 安定ソート: 同じ start_ms で trim_silence と sfx が並んだ場合、
    # type 名の辞書順 (sfx > trim_silence) に整列したのち
    # end_ms が早いものを先に置く。tuple のフィールド順がそのまま
    # ソート優先度になることをコメントで明示する。
    def _event_sort_key(item: dict[str, Any]) -> tuple[int, str, int]:
        start_ms = int(item["start_ms"])
        kind = str(item["type"])
        end_ms = int(item.get("end_ms", item["start_ms"]))
        return (start_ms, kind, end_ms)

    events.sort(key=_event_sort_key)

    payload = {"events": events}
    events_path = config.out_dir / "events.json"
    write_json(events_path, payload)

    return {"events": str(events_path)}
