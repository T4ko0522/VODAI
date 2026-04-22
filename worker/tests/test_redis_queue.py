"""Tests for src.infra.redis_queue."""

from __future__ import annotations

import json
from dataclasses import asdict
from unittest import mock

from src.infra.redis_queue import (
    JOB_QUEUE_PREFIX,
    RESULT_QUEUE_PREFIX,
    JobMessage,
    ResultMessage,
    pop_job,
    push_result,
)


def test_job_message_fields() -> None:
    """JobMessage holds all expected fields."""
    msg = JobMessage(
        job_id="j1",
        user_id="u1",
        project_id="p1",
        type="analyze",
        input={"asset_id": "a1", "file_key": "path/to/file"},
        attempt=2,
        created_at="2026-04-12T00:00:00Z",
    )
    assert msg.job_id == "j1"
    assert msg.input["asset_id"] == "a1"
    assert msg.attempt == 2


def test_result_message_serialization() -> None:
    """ResultMessage round-trips through JSON."""
    msg = ResultMessage(
        job_id="j1",
        attempt=1,
        status="done",
        result_path="analysis/u/p/j1",
    )
    data = json.dumps(asdict(msg))
    decoded = json.loads(data)
    assert decoded["job_id"] == "j1"
    assert decoded["attempt"] == 1
    assert decoded["status"] == "done"
    assert decoded["result_path"] == "analysis/u/p/j1"
    assert decoded["error"] == ""


def test_pop_job_returns_none_on_timeout() -> None:
    """pop_job returns None when BRPOP times out."""
    client = mock.MagicMock()
    client.brpop.return_value = None

    result = pop_job(client, "analyze", timeout=1)
    assert result is None
    client.brpop.assert_called_once_with(JOB_QUEUE_PREFIX + "analyze", timeout=1)


def test_pop_job_parses_message() -> None:
    """pop_job correctly deserializes a Redis message."""
    payload = json.dumps(
        {
            "job_id": "j-abc",
            "user_id": "u-1",
            "project_id": "p-1",
            "type": "analyze",
            "input": {"asset_id": "a-1", "file_key": "path"},
            "attempt": 3,
            "created_at": "2026-04-12T00:00:00Z",
        }
    )
    client = mock.MagicMock()
    client.brpop.return_value = ("vodai:jobs:analyze", payload)

    msg = pop_job(client, "analyze")
    assert msg is not None
    assert msg.job_id == "j-abc"
    assert msg.attempt == 3
    assert msg.input["file_key"] == "path"


def test_push_result_calls_lpush() -> None:
    """push_result serializes and pushes to the correct key."""
    client = mock.MagicMock()
    msg = ResultMessage(job_id="j-1", attempt=2, status="done", result_path="analysis/u/p/j-1")

    push_result(client, "analyze", msg)

    client.lpush.assert_called_once()
    args = client.lpush.call_args
    assert args[0][0] == RESULT_QUEUE_PREFIX + "analyze"
    pushed_data = json.loads(args[0][1])
    assert pushed_data["job_id"] == "j-1"
    assert pushed_data["attempt"] == 2
    assert pushed_data["status"] == "done"
