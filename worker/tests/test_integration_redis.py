"""Integration test: Redis round-trip (requires running Redis).

Run: REDIS_PASSWORD=minioadmin uv run pytest tests/test_integration_redis.py -v -m integration
"""

from __future__ import annotations

import json
import os
from collections.abc import Generator
from typing import Any, cast

import pytest
import redis

from src.infra.redis_queue import (
    JOB_QUEUE_PREFIX,
    RESULT_QUEUE_PREFIX,
    ResultMessage,
    pop_job,
    push_result,
)

pytestmark = pytest.mark.integration


@pytest.fixture()
def redis_client() -> Generator[redis.Redis, None, None]:
    """Create a Redis client for integration tests."""
    client = redis.Redis(
        host=os.environ.get("REDIS_HOST", "localhost"),
        port=int(os.environ.get("REDIS_PORT", "6379")),
        password=os.environ.get("REDIS_PASSWORD", ""),
        db=0,
        decode_responses=True,
    )
    client.ping()
    yield client
    # Cleanup test keys
    for key in cast("list[Any]", client.keys("vodai:*:__test__*")):
        client.delete(key)
    client.close()


def test_push_pop_round_trip(redis_client: redis.Redis) -> None:
    """Job push + BRPOP returns the same message."""
    job_type = "__test__analyze"
    queue_key = JOB_QUEUE_PREFIX + job_type

    payload = json.dumps(
        {
            "job_id": "int-test-1",
            "user_id": "u-1",
            "project_id": "p-1",
            "type": job_type,
            "input": {"asset_id": "a-1", "file_key": "test/path"},
            "attempt": 1,
            "created_at": "2026-04-12T00:00:00Z",
        }
    )
    redis_client.lpush(queue_key, payload)

    msg = pop_job(redis_client, job_type, timeout=2)
    assert msg is not None
    assert msg.job_id == "int-test-1"
    assert msg.input["asset_id"] == "a-1"

    # Cleanup
    redis_client.delete(queue_key)


def test_result_push_pop(redis_client: redis.Redis) -> None:
    """Result push + BRPOP returns the same result."""
    job_type = "__test__analyze"
    result_key = RESULT_QUEUE_PREFIX + job_type

    result = ResultMessage(
        job_id="int-test-2",
        attempt=1,
        status="done",
        result_path="analysis/u/p/int-test-2",
    )
    push_result(redis_client, job_type, result)

    raw = cast("tuple[Any, Any] | None", redis_client.brpop(result_key, timeout=2))
    assert raw is not None
    data = json.loads(raw[1])
    assert data["job_id"] == "int-test-2"
    assert data["attempt"] == 1
    assert data["status"] == "done"

    # Cleanup
    redis_client.delete(result_key)
