"""Time-related utilities."""

from __future__ import annotations

import datetime as dt
import random
import string


def utc_now() -> str:
    """Return current UTC time in ISO format."""
    return dt.datetime.now(dt.timezone.utc).isoformat()


def generate_run_id() -> str:
    """Generate unique run ID with timestamp and random suffix."""
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    rand = "".join(random.choices(string.ascii_lowercase + string.digits, k=6))
    return f"{stamp}-{rand}"
