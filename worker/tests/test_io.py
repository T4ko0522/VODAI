"""Tests for utils.io."""

from __future__ import annotations

from pathlib import Path

from src.utils.io import ensure_dir, read_json, write_json


def test_write_then_read_round_trip(tmp_path: Path) -> None:
    payload = {"name": "テスト", "items": [1, 2, 3], "nested": {"flag": True}}
    target = tmp_path / "data.json"
    write_json(target, payload)
    assert read_json(target) == payload


def test_write_json_uses_utf8_without_ascii_escape(tmp_path: Path) -> None:
    target = tmp_path / "data.json"
    write_json(target, {"text": "あいう"})
    raw = target.read_text(encoding="utf-8")
    # ensure_ascii=False: non-ASCII must NOT be escaped to \uXXXX.
    assert "あいう" in raw
    assert "\\u" not in raw


def test_write_json_indents_with_two_spaces(tmp_path: Path) -> None:
    target = tmp_path / "data.json"
    write_json(target, {"a": 1, "b": 2})
    text = target.read_text(encoding="utf-8")
    assert "\n  " in text


def test_ensure_dir_creates_nested_paths(tmp_path: Path) -> None:
    target = tmp_path / "a" / "b" / "c"
    ensure_dir(target)
    assert target.is_dir()


def test_ensure_dir_is_idempotent(tmp_path: Path) -> None:
    target = tmp_path / "exists"
    ensure_dir(target)
    ensure_dir(target)
    assert target.is_dir()
