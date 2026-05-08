"""Tests for utils.command.run_command."""

from __future__ import annotations

import subprocess
from pathlib import Path
from unittest import mock

import pytest

from src.errors import PermanentError, TransientError
from src.utils.command import run_command


def _completed(
    returncode: int = 0,
    stdout: str = "",
    stderr: str = "",
) -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess(
        args=["dummy"],
        returncode=returncode,
        stdout=stdout,
        stderr=stderr,
    )


class TestRunCommand:
    def test_writes_log_with_command_and_outputs(self, tmp_path: Path) -> None:
        log_path = tmp_path / "logs" / "run.log"
        with mock.patch(
            "subprocess.run",
            return_value=_completed(returncode=0, stdout="hello", stderr="warn"),
        ):
            proc = run_command(
                args=["echo", "hello"],
                log_path=log_path,
                timeout_sec=10,
            )
        assert proc.returncode == 0
        text = log_path.read_text(encoding="utf-8")
        assert "command=echo hello" in text
        assert "returncode=0" in text
        assert "hello" in text  # stdout body
        assert "warn" in text  # stderr body

    def test_creates_log_parent_directory(self, tmp_path: Path) -> None:
        log_path = tmp_path / "deep" / "dir" / "run.log"
        with mock.patch("subprocess.run", return_value=_completed()):
            run_command(args=["x"], log_path=log_path, timeout_sec=1)
        assert log_path.parent.is_dir()
        assert log_path.exists()

    def test_file_not_found_raises_permanent_error_and_logs(
        self, tmp_path: Path
    ) -> None:
        log_path = tmp_path / "run.log"
        with mock.patch(
            "subprocess.run",
            side_effect=FileNotFoundError("no such file"),
        ):
            with pytest.raises(PermanentError, match="command not found: missing-bin"):
                run_command(
                    args=["missing-bin", "--flag"],
                    log_path=log_path,
                    timeout_sec=1,
                )
        text = log_path.read_text(encoding="utf-8")
        assert "command=missing-bin --flag" in text
        assert "error=" in text

    def test_timeout_raises_transient_error_and_logs(
        self, tmp_path: Path
    ) -> None:
        log_path = tmp_path / "run.log"
        with mock.patch(
            "subprocess.run",
            side_effect=subprocess.TimeoutExpired(cmd=["sleep"], timeout=1),
        ):
            with pytest.raises(TransientError, match="command timed out after 1s"):
                run_command(
                    args=["sleep", "10"],
                    log_path=log_path,
                    timeout_sec=1,
                )
        text = log_path.read_text(encoding="utf-8")
        assert "command=sleep 10" in text
        assert "TimeoutExpired" in text

    def test_quoting_handles_args_with_spaces(self, tmp_path: Path) -> None:
        log_path = tmp_path / "run.log"
        with mock.patch("subprocess.run", return_value=_completed()):
            run_command(
                args=["echo", "hello world"],
                log_path=log_path,
                timeout_sec=1,
            )
        text = log_path.read_text(encoding="utf-8")
        # shlex.quote wraps args containing whitespace in single quotes.
        assert "'hello world'" in text
