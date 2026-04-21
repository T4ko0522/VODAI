"""Burn highlight markers (and optionally transcript) into a video.

Usage:
    uv run python scripts/highlight_subtitle.py <input.mp4> \\
        --highlights <run/highlights.json> \\
        [--transcript <run/transcript.json>] \\
        [--output <out.mp4>]

highlights.json (phase8_highlights 出力) の各区間に対し、
トップ中央に「【盛り上がり:感情】 z=X.XX」または「【盛り上がり:音量】 z=X.XX」を
大きく赤字で表示する（source フィールドで出し分け）。
--transcript を渡すと下段に字幕も重畳する。
"""

from __future__ import annotations

import argparse
import json
import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("highlight_subtitle")


@dataclass
class Highlight:
    start_ms: int
    end_ms: int
    source: str
    z_max: float
    metric_max: float


@dataclass
class TranscriptSegment:
    start_ms: int
    end_ms: int
    text: str


# ASS: 1行1スタイル仕様のため折返し不可 — E501 無効化
_ASS_HEADER = (
    "[Script Info]\n"
    "Title: Highlight Markers\n"
    "ScriptType: v4.00+\n"
    "PlayResX: 1920\n"
    "PlayResY: 1080\n"
    "\n"
    "[V4+ Styles]\n"
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"  # noqa: E501
    "Style: Highlight,Arial,84,&H000000FF,&H000000FF,&H00FFFFFF,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,8,20,20,80,1\n"  # noqa: E501
    "Style: Transcript,Arial,42,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,0,2,40,40,60,1\n"  # noqa: E501
    "\n"
    "[Events]\n"
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
)


def _fmt_ts(ms: int) -> str:
    h, rem = divmod(ms, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, cs = divmod(rem, 1000)
    return f"{h}:{m:02d}:{s:02d}.{cs // 10:02d}"


def _ass_escape(text: str) -> str:
    # ASS Dialogue の Text 列は「,」でフィールド分割されないが、
    # ライブラリ実装によってはトラブルになるため全角に寄せる
    return text.replace("\n", " ").replace("\r", " ")


def _load_highlights(path: Path) -> list[Highlight]:
    data = json.loads(path.read_text(encoding="utf-8"))
    items: list[Highlight] = []
    for h in data.get("highlights", []):
        items.append(
            Highlight(
                start_ms=int(h["start_ms"]),
                end_ms=int(h["end_ms"]),
                source=str(h.get("source", "arousal")),
                z_max=float(h.get("z_score_max", 0.0)),
                metric_max=float(h.get("metric_max", 0.0)),
            )
        )
    return items


_SOURCE_LABEL = {
    "arousal": "感情",
    "volume": "音量",
}


def _load_transcript(path: Path) -> list[TranscriptSegment]:
    data = json.loads(path.read_text(encoding="utf-8"))
    items: list[TranscriptSegment] = []
    for s in data.get("segments", []):
        text = str(s.get("text", "")).strip()
        if not text:
            continue
        items.append(
            TranscriptSegment(
                start_ms=int(s["start_ms"]),
                end_ms=int(s["end_ms"]),
                text=text,
            )
        )
    return items


def _write_ass(
    highlights: list[Highlight],
    transcripts: list[TranscriptSegment],
    dst: Path,
) -> None:
    lines = [_ASS_HEADER]
    for h in highlights:
        start = _fmt_ts(h.start_ms)
        end = _fmt_ts(h.end_ms)
        label = _SOURCE_LABEL.get(h.source, h.source)
        text = f"{{\\fad(120,120)}}【盛り上がり:{label}】 z={h.z_max:.2f}"
        lines.append(f"Dialogue: 1,{start},{end},Highlight,,0,0,0,,{text}")
    for t in transcripts:
        start = _fmt_ts(t.start_ms)
        end = _fmt_ts(t.end_ms)
        lines.append(
            f"Dialogue: 0,{start},{end},Transcript,,0,0,0,,{_ass_escape(t.text)}"
        )
    dst.write_text("\n".join(lines) + "\n", encoding="utf-8")
    logger.info(
        "ass written: %s (highlights=%d, transcript=%d)",
        dst,
        len(highlights),
        len(transcripts),
    )


def _require_ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise SystemExit("ffmpeg not found on PATH.")
    return path


def _burn(ffmpeg: str, video: Path, ass: Path, out: Path) -> None:
    ass_filter = str(ass).replace("\\", "/").replace(":", r"\:")
    vf = f"ass='{ass_filter}'"
    logger.info("burning: %s -> %s", video, out)
    subprocess.run(
        [ffmpeg, "-y", "-i", str(video), "-vf", vf, "-c:a", "copy", str(out)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Input video")
    parser.add_argument(
        "--highlights", type=Path, required=True, help="highlights.json path"
    )
    parser.add_argument(
        "--transcript",
        type=Path,
        default=None,
        help="Optional transcript.json to overlay at bottom",
    )
    parser.add_argument("--output", type=Path, default=None, help="Output mp4 path")
    args = parser.parse_args()

    input_path: Path = args.input.resolve()
    if not input_path.exists():
        raise SystemExit(f"input not found: {input_path}")

    highlights = _load_highlights(args.highlights.resolve())
    logger.info("loaded %d highlights", len(highlights))

    transcripts: list[TranscriptSegment] = []
    if args.transcript:
        transcripts = _load_transcript(args.transcript.resolve())
        logger.info("loaded %d transcript segments", len(transcripts))

    ass_path = input_path.with_name(f"{input_path.stem}_highlights.ass")
    out_path = (
        args.output.resolve()
        if args.output
        else input_path.with_name(f"{input_path.stem}_highlights.mp4")
    )

    _write_ass(highlights, transcripts, ass_path)
    ffmpeg = _require_ffmpeg()
    _burn(ffmpeg, input_path, ass_path, out_path)

    logger.info("done: %s", out_path)


if __name__ == "__main__":
    main()
