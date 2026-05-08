"""Subprocess command execution utilities."""

from __future__ import annotations

import shlex
import subprocess
from pathlib import Path

from src.errors import PermanentError, TransientError
from src.utils.io import ensure_dir
from src.utils.time import utc_now


def run_command(
    args: list[str],
    log_path: Path,
    timeout_sec: int,
) -> subprocess.CompletedProcess[str]:
    """Execute command and log output to file.

    ``timeout_sec`` の単位は秒 (suffix `_sec` で明示)。
    ``subprocess.run(timeout=...)`` は秒受けなのでそのまま渡している。

    Raises ``PermanentError`` if the binary is missing (e.g. ffmpeg not installed)
    and ``TransientError`` if the command exceeds ``timeout_sec``. Both are
    subclasses of ``WorkerError`` so the dispatcher can classify them correctly.
    """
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
        raise PermanentError(f"command not found: {args[0]}", step="command") from exc
    except subprocess.TimeoutExpired as exc:
        # タイムアウトは外部リソース起因の可能性が高く、再試行可能 (transient)。
        # WorkerError 階層に乗せないと job_loop の except Exception で
        # ERR_WORKER_INTERNAL に分類されてしまい、Go 側のリトライ制御から外れる。
        log_path.write_text(
            f"started_at_utc={started}\ncommand={command_text}\n"
            f"error=TimeoutExpired(after {timeout_sec}s)\n",
            encoding="utf-8",
        )
        raise TransientError(
            f"command timed out after {timeout_sec}s: {args[0]}",
            step="command",
        ) from exc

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
