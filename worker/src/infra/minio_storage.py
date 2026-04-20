"""MinIO client for downloading input files and uploading analysis results."""

from __future__ import annotations

import logging
from pathlib import Path

import urllib3
from minio import Minio

from src.settings import MinIOSettings

logger = logging.getLogger(__name__)

# JSON files produced by the pipeline that should be uploaded.
UPLOAD_TARGETS = [
    "transcript.json",
    "emotion.json",
    "shots.json",
    "silence.json",
    "events.json",
    "pattern.json",
    "highlights.json",
    "meta.json",
]


_MINIO_TIMEOUT_SEC = 60


def create_minio_client(settings: MinIOSettings) -> Minio:
    """Create a MinIO client from settings with connection timeout."""
    timeout = urllib3.Timeout(connect=_MINIO_TIMEOUT_SEC, read=_MINIO_TIMEOUT_SEC)
    http_client = urllib3.PoolManager(timeout=timeout, retries=urllib3.Retry(total=0))
    return Minio(
        endpoint=settings.endpoint,
        access_key=settings.access_key,
        secret_key=settings.secret_key,
        secure=settings.secure,
        http_client=http_client,
    )


def download_file(client: Minio, bucket: str, key: str, dest: Path) -> None:
    """Download a file from MinIO to a local path."""
    client.fget_object(bucket, key, str(dest))


def upload_analysis_results(
    client: Minio,
    bucket: str,
    out_dir: Path,
    prefix: str,
) -> list[str]:
    """Upload pipeline JSON outputs to MinIO under the given prefix.

    Returns the list of uploaded object keys.
    """
    uploaded: list[str] = []
    for filename in UPLOAD_TARGETS:
        local_path = out_dir / filename
        if not local_path.exists():
            logger.warning("skip missing artifact: %s", local_path)
            continue

        object_key = f"{prefix}/{filename}"
        client.fput_object(
            bucket,
            object_key,
            str(local_path),
            content_type="application/json",
        )
        uploaded.append(object_key)
        logger.debug("uploaded: %s", object_key)

    logger.info("upload complete: %d files to %s/", len(uploaded), prefix)
    return uploaded
