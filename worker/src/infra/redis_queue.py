"""Redis queue consumer and result publisher."""

from __future__ import annotations

import json
import logging
from dataclasses import asdict, dataclass
from typing import Any, cast

import redis

from src.settings import RedisSettings

logger = logging.getLogger(__name__)

JOB_QUEUE_PREFIX = "vodai:jobs:"
RESULT_QUEUE_PREFIX = "vodai:results:"


@dataclass(frozen=True)
class JobMessage:
    """Payload received from the Redis job queue."""

    job_id: str
    user_id: str
    project_id: str
    type: str
    input: dict[str, Any]
    attempt: int
    created_at: str


@dataclass(frozen=True)
class ResultMessage:
    """Payload pushed to the Redis result queue.

    ``attempt`` must echo the value from the originating ``JobMessage`` so
    that Go side can drop delayed results from a previous attempt.
    """

    job_id: str
    attempt: int
    status: str  # "done" or "failed"
    error: str = ""
    error_code: str = ""
    result_path: str = ""


def create_redis_client(settings: RedisSettings) -> redis.Redis:
    """Create and verify a Redis connection."""
    client = redis.Redis(
        host=settings.host,
        port=settings.port,
        password=settings.password,
        db=settings.db,
        decode_responses=True,
    )
    client.ping()
    logger.info("redis connected: %s:%d db=%d", settings.host, settings.port, settings.db)
    return client


def pop_job(client: redis.Redis, job_type: str, timeout: float = 5) -> JobMessage | None:
    """Block-pop a job from the type-specific queue. Returns None on timeout.

    redis-py は timeout に float を受け付けるため、シャットダウン応答性
    向上のため小数秒指定を許容する。
    """
    key = JOB_QUEUE_PREFIX + job_type
    result = cast("tuple[Any, Any] | None", client.brpop(key, timeout=timeout))
    if result is None:
        return None

    _, raw = result
    data = json.loads(raw)
    return JobMessage(
        job_id=data["job_id"],
        user_id=data["user_id"],
        project_id=data["project_id"],
        type=data["type"],
        input=data.get("input", {}),
        attempt=data.get("attempt", 1),
        created_at=data.get("created_at", ""),
    )


def push_result(client: redis.Redis, job_type: str, msg: ResultMessage) -> None:
    """Push a result message to the type-specific result queue."""
    key = RESULT_QUEUE_PREFIX + job_type
    payload = json.dumps(asdict(msg), ensure_ascii=False)
    client.lpush(key, payload)
    logger.info("result pushed: job_id=%s status=%s", msg.job_id, msg.status)
