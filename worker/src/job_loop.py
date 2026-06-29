"""Redis BRPOP job loop entry point for VODAI worker."""

from __future__ import annotations

import logging
import shutil
import signal
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

from src.config import create_config
from src.errors import PermanentError, TransientError
from src.infra.minio_storage import create_minio_client, download_file, upload_analysis_results
from src.infra.redis_queue import (
    JobMessage,
    ResultMessage,
    create_redis_client,
    pop_job,
    push_result,
)
from src.pipeline.runner import run_pipeline
from src.pipeline.types import ASRBackend
from src.settings import WorkerSettings, load_settings

logger = logging.getLogger(__name__)

HANDLED_JOB_TYPE = "analyze"
_VALID_ASR_BACKENDS = ("voxtral", "chirp")


@dataclass(frozen=True)
class JobInput:
    """Validated payload pulled from ``JobMessage.input``.

    ``asr_backend`` and ``context_bias`` are per-job overrides applied on
    top of the env-level ``WorkerSettings`` defaults so that a single
    worker process can serve jobs that target different ASR backends.
    """

    file_key: str
    asr_backend: ASRBackend | None = None
    context_bias: list[str] | None = None


def _setup_logging() -> None:
    """Configure structured logging."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
        stream=sys.stderr,
    )


def _validate_input(raw_input: dict[str, Any]) -> JobInput:
    """Validate ``JobMessage.input`` and return a typed ``JobInput``.

    Required:
        ``file_key`` — MinIO object key for the source media.

    Optional per-job overrides (fall back to env settings when absent):
        ``asr_backend`` — ``"voxtral"`` or ``"chirp"``.
        ``context_bias`` — list of strings forwarded to the ASR backend.
    """
    file_key = raw_input.get("file_key", "")
    if not file_key:
        raise ValueError(f"missing required input field: file_key={file_key!r}")

    raw_backend = raw_input.get("asr_backend")
    asr_backend: ASRBackend | None = None
    if raw_backend is not None:
        if not isinstance(raw_backend, str) or raw_backend not in _VALID_ASR_BACKENDS:
            raise ValueError(
                f"invalid asr_backend: {raw_backend!r} "
                f"(expected one of {_VALID_ASR_BACKENDS})"
            )
        asr_backend = cast(ASRBackend, raw_backend)

    raw_bias = raw_input.get("context_bias")
    context_bias: list[str] | None = None
    if raw_bias is not None:
        if not isinstance(raw_bias, list) or not all(isinstance(t, str) for t in raw_bias):
            raise ValueError(
                f"invalid context_bias: expected list[str], got {type(raw_bias).__name__}"
            )
        context_bias = list(raw_bias)

    return JobInput(
        file_key=str(file_key),
        asr_backend=asr_backend,
        context_bias=context_bias,
    )


def _build_result_prefix(user_id: str, project_id: str, job_id: str) -> str:
    """Compose the MinIO prefix where this job's analysis results are stored.

    Including ``job_id`` keeps re-analysis runs isolated per execution, so a
    later job cannot silently overwrite artifacts produced by a previous one.
    """
    return f"analysis/{user_id}/{project_id}/{job_id}"


def _process_job(job: JobMessage, settings: WorkerSettings) -> ResultMessage:
    """Download, run pipeline, upload results, return result message."""
    job_input = _validate_input(job.input)
    # tempfile.TemporaryDirectory の context manager に置き換える案もあるが、
    # 関数本体が複数箇所から ResultMessage を return する構造のため、
    # mkdtemp + try/finally のほうがインデントが浅く保てる。
    # cleanup は finally + shutil.rmtree(ignore_errors=True) が担保する。
    work_dir = Path(tempfile.mkdtemp(prefix=f"vodai-{job.job_id}-"))

    try:
        # Download input video from MinIO
        minio_client = create_minio_client(settings.minio)
        input_path = work_dir / "input_video"
        download_file(minio_client, settings.minio.bucket, job_input.file_key, input_path)
        logger.info(
            "downloaded input: job_id=%s file_key=%s",
            job.job_id,
            job_input.file_key,
        )

        # Resolve per-job ASR backend override; otherwise fall back to env.
        # ``settings.asr_backend`` is validated by ``_load_asr_backend`` at startup,
        # so the cast is safe.
        asr_backend: ASRBackend = job_input.asr_backend or cast(
            ASRBackend, settings.asr_backend
        )
        logger.info(
            "asr backend resolved: job_id=%s backend=%s source=%s",
            job.job_id,
            asr_backend,
            "job" if job_input.asr_backend else "env",
        )

        # Build pipeline config
        out_dir = work_dir / "output"
        config = create_config(
            input_file=str(input_path),
            out_dir=str(out_dir),
            asr_backend=asr_backend,
            asr_context_bias=job_input.context_bias,
            mistral_api_key=settings.mistral_api_key,
            gcp_project_id=settings.chirp.project_id,
            chirp_location=settings.chirp.location,
            chirp_model=settings.chirp.model,
            chirp_language=settings.chirp.language,
            chirp_gcs_bucket=settings.chirp.gcs_bucket,
            huggingface_token=settings.huggingface_token,
            diarize=settings.enable_diarization,
            emotion_model=settings.emotion_model,
            emotion_device=settings.emotion_device,
        )

        # Run analysis pipeline
        exit_code = run_pipeline(config)
        if exit_code != 0:
            return ResultMessage(
                job_id=job.job_id,
                attempt=job.attempt,
                status="failed",
                error="pipeline exited with non-zero code",
                error_code="ERR_PIPELINE_FAILED",
            )

        # Upload results to MinIO
        result_prefix = _build_result_prefix(job.user_id, job.project_id, job.job_id)
        upload_analysis_results(minio_client, settings.minio.bucket, out_dir, result_prefix)
        logger.info(
            "uploaded results: job_id=%s prefix=%s",
            job.job_id,
            result_prefix,
        )

        return ResultMessage(
            job_id=job.job_id,
            attempt=job.attempt,
            status="done",
            result_path=result_prefix,
        )

    except ValueError as exc:
        return ResultMessage(
            job_id=job.job_id,
            attempt=job.attempt,
            status="failed",
            error=str(exc),
            error_code="ERR_INVALID_INPUT",
        )
    except TransientError as exc:
        logger.warning(
            "transient failure: job_id=%s step=%s error=%s",
            job.job_id,
            exc.step,
            exc,
        )
        return ResultMessage(
            job_id=job.job_id,
            attempt=job.attempt,
            status="failed",
            error=str(exc),
            error_code="ERR_TRANSIENT",
        )
    except PermanentError as exc:
        logger.error(
            "permanent failure: job_id=%s step=%s error=%s",
            job.job_id,
            exc.step,
            exc,
        )
        return ResultMessage(
            job_id=job.job_id,
            attempt=job.attempt,
            status="failed",
            error=str(exc),
            error_code="ERR_PERMANENT",
        )
    except Exception as exc:
        logger.exception("unexpected failure: job_id=%s", job.job_id)
        return ResultMessage(
            job_id=job.job_id,
            attempt=job.attempt,
            status="failed",
            error=str(exc),
            error_code="ERR_WORKER_INTERNAL",
        )
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def main() -> int:
    """Main job loop entry point."""
    _setup_logging()
    settings = load_settings()

    redis_client = create_redis_client(settings.redis)
    logger.info(
        "job loop started: type=%s asr_backend=%s",
        HANDLED_JOB_TYPE,
        settings.asr_backend,
    )

    running = True

    def _shutdown(signum: int, _frame: Any) -> None:
        nonlocal running
        logger.info("shutdown signal received: %s", signal.Signals(signum).name)
        running = False

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    try:
        while running:
            job = pop_job(redis_client, HANDLED_JOB_TYPE, timeout=5)
            if job is None:
                continue

            logger.info(
                "job received: job_id=%s project_id=%s attempt=%d",
                job.job_id,
                job.project_id,
                job.attempt,
            )

            result = _process_job(job, settings)
            push_result(redis_client, HANDLED_JOB_TYPE, result)
    finally:
        # 例外で抜けた場合も Redis 接続を確実にクローズする。
        redis_client.close()
        logger.info("job loop stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
