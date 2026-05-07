"""Tests for utils.time."""

from __future__ import annotations

import datetime as dt
import re

from src.utils.time import generate_run_id, utc_now


def test_utc_now_is_iso_with_utc_offset() -> None:
    value = utc_now()
    parsed = dt.datetime.fromisoformat(value)
    assert parsed.tzinfo is not None
    assert parsed.utcoffset() == dt.timedelta(0)


def test_generate_run_id_format() -> None:
    rid = generate_run_id()
    # YYYYMMDDTHHMMSSZ-xxxxxx (lowercase alnum suffix)
    assert re.fullmatch(r"\d{8}T\d{6}Z-[a-z0-9]{6}", rid)


def test_generate_run_id_changes_per_call() -> None:
    # 6-char random suffix gives ~2.1B combinations; sequential calls in the
    # same second should still differ with overwhelming probability.
    ids = {generate_run_id() for _ in range(50)}
    assert len(ids) == 50
