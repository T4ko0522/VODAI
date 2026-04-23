"""Quick smoke test: transcribe a 60s clip via Chirp 3 only.

Used to isolate Chirp setup from the full compare flow.
"""

from __future__ import annotations

import logging
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.infra.chirp import ChirpClient  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")


def main() -> None:
    src = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "audio.wav"
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(src),
                "-t",
                "60",
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                str(wav),
            ],
            check=True,
        )
        client = ChirpClient()
        result = client.transcribe(wav)
        print(f"segments={len(result.segments)}")
        for seg in result.segments[:10]:
            print(f"  [{seg.start_ms / 1000:6.2f}-{seg.end_ms / 1000:6.2f}] {seg.text}")


if __name__ == "__main__":
    main()
