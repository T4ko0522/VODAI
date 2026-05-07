"""Tests for video.scenes.detect_shots."""

from __future__ import annotations

import json
import sys
import types
from pathlib import Path

import pytest

from src.pipeline.types import RunnerConfig
from src.video.scenes import detect_shots


def _config(tmp_path: Path, *, scene_threshold: float = 27.0) -> RunnerConfig:
    return RunnerConfig(
        input_file=tmp_path / "input.mp4",
        out_dir=tmp_path,
        scene_threshold=scene_threshold,
    )


class _FakeTimecode:
    def __init__(self, seconds: float) -> None:
        self._seconds = seconds

    def get_seconds(self) -> float:
        return self._seconds


class _FakeSceneManager:
    """Stand-in for scenedetect.SceneManager that returns a fixed scene list."""

    def __init__(self, scenes: list[tuple[float, float]]) -> None:
        self._scenes = scenes
        self.detector: object | None = None

    def add_detector(self, detector: object) -> None:
        self.detector = detector

    def detect_scenes(self, video: object) -> None:
        del video  # signature mirrors scenedetect's API; argument unused here

    def get_scene_list(self) -> list[tuple[_FakeTimecode, _FakeTimecode]]:
        return [(_FakeTimecode(s), _FakeTimecode(e)) for (s, e) in self._scenes]


def _install_fake_scenedetect(
    monkeypatch: pytest.MonkeyPatch,
    scenes: list[tuple[float, float]],
) -> None:
    fake_scenedetect = types.SimpleNamespace(
        SceneManager=lambda: _FakeSceneManager(scenes),
        open_video=lambda path: ("video", path),
    )
    fake_detectors = types.SimpleNamespace(
        ContentDetector=lambda threshold=27.0: ("content", threshold),
    )
    monkeypatch.setitem(sys.modules, "scenedetect", fake_scenedetect)
    monkeypatch.setitem(sys.modules, "scenedetect.detectors", fake_detectors)


class TestDetectShotsNormalPath:
    def test_writes_shots_with_start_end_in_ms(
        self,
        monkeypatch: pytest.MonkeyPatch,
        tmp_path: Path,
    ) -> None:
        _install_fake_scenedetect(monkeypatch, scenes=[(0.0, 5.5), (5.5, 12.0)])

        artifacts = detect_shots(_config(tmp_path), input_duration_ms=None)

        shots_path = tmp_path / "shots.json"
        assert shots_path.exists()
        assert artifacts == {"shots": str(shots_path)}

        data = json.loads(shots_path.read_text(encoding="utf-8"))
        assert data["detector"] == "content"
        assert data["threshold"] == 27.0
        assert data["shots"] == [
            {"start_ms": 0, "end_ms": 5500},
            {"start_ms": 5500, "end_ms": 12000},
        ]
        assert data["cut_points_ms"] == [0, 5500]

    def test_cut_points_are_sorted_and_deduplicated(
        self,
        monkeypatch: pytest.MonkeyPatch,
        tmp_path: Path,
    ) -> None:
        _install_fake_scenedetect(
            monkeypatch,
            scenes=[(2.0, 4.0), (0.0, 2.0), (2.0, 6.0)],
        )

        detect_shots(_config(tmp_path), input_duration_ms=None)

        data = json.loads((tmp_path / "shots.json").read_text(encoding="utf-8"))
        assert data["cut_points_ms"] == [0, 2000]

    def test_threshold_is_propagated_to_payload(
        self,
        monkeypatch: pytest.MonkeyPatch,
        tmp_path: Path,
    ) -> None:
        _install_fake_scenedetect(monkeypatch, scenes=[(0.0, 1.0)])

        detect_shots(
            _config(tmp_path, scene_threshold=15.5),
            input_duration_ms=None,
        )

        data = json.loads((tmp_path / "shots.json").read_text(encoding="utf-8"))
        assert data["threshold"] == 15.5


class TestDetectShotsFallback:
    def test_emits_single_full_length_shot_when_scenedetect_missing(
        self,
        monkeypatch: pytest.MonkeyPatch,
        tmp_path: Path,
    ) -> None:
        # Force the in-function `from scenedetect import ...` to raise ImportError.
        monkeypatch.setitem(sys.modules, "scenedetect", None)

        artifacts = detect_shots(_config(tmp_path), input_duration_ms=10_000)

        assert set(artifacts.keys()) == {"shots", "shots_warning"}
        # Subclasses of ImportError (e.g. ModuleNotFoundError) are also acceptable;
        # anchor on the offending module name instead.
        assert "scenedetect" in artifacts["shots_warning"]

        data = json.loads((tmp_path / "shots.json").read_text(encoding="utf-8"))
        assert data["detector"] == "fallback_single_shot"
        assert data["shots"] == [{"start_ms": 0, "end_ms": 10_000}]
        assert data["cut_points_ms"] == [0]

    def test_fallback_uses_zero_end_when_duration_unknown(
        self,
        monkeypatch: pytest.MonkeyPatch,
        tmp_path: Path,
    ) -> None:
        monkeypatch.setitem(sys.modules, "scenedetect", None)

        detect_shots(_config(tmp_path), input_duration_ms=None)

        data = json.loads((tmp_path / "shots.json").read_text(encoding="utf-8"))
        assert data["shots"] == [{"start_ms": 0, "end_ms": 0}]

    def test_fallback_uses_zero_end_for_non_positive_duration(
        self,
        monkeypatch: pytest.MonkeyPatch,
        tmp_path: Path,
    ) -> None:
        monkeypatch.setitem(sys.modules, "scenedetect", None)

        detect_shots(_config(tmp_path), input_duration_ms=0)

        data = json.loads((tmp_path / "shots.json").read_text(encoding="utf-8"))
        assert data["shots"] == [{"start_ms": 0, "end_ms": 0}]
