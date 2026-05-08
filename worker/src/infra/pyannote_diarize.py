"""Speaker diarization via pyannote-audio.

Wraps ``pyannote.audio.Pipeline`` so the rest of the codebase can talk
to a small domain-focused interface that returns
:class:`src.domain.asr.DiarizationTurn` objects.

Access to ``pyannote/speaker-diarization-3.1`` is gated — the HF account
associated with the supplied token must have accepted the model terms.
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any, cast

from src.domain.asr import DiarizationTurn
from src.errors import PermanentError, TransientError

if TYPE_CHECKING:  # pragma: no cover - typing only
    from pyannote.audio import Pipeline as PyannotePipeline

logger = logging.getLogger(__name__)

_DEFAULT_MODEL = "pyannote/speaker-diarization-3.1"
_STEP = "pyannote_diarize"

# pyannote / speechbrain / torch まわりの monkey-patch は module import の
# 副作用にしないため、PyannoteDiarizer の初回インスタンス化時に一度だけ実行する。
# `_setup_lock` で多重実行・スレッド競合を防ぐ。
_setup_done = False
_setup_lock = threading.Lock()


def _apply_compat_patches() -> None:
    """pyannote-audio が動作するために必要な互換 patch をまとめて適用する。

    - huggingface_hub: pyannote-audio (<=3.4) は ``use_auth_token`` を
      ``hf_hub_download`` に渡すが、huggingface-hub >=1.0 でこの引数は削除
      されたため legacy → ``token`` への翻訳を挟む。
    - torch.load: PyTorch 2.6 から ``weights_only=True`` がデフォルトに
      なったが、pyannote のチェックポイントは pickle された Python オブジェクト
      を含むため明示的に False を渡す（モデルは公式 HF repo 由来で
      transformers / mistralai と同等の信頼レベル）。
    - speechbrain LazyModule: ``inspect.stack()`` 経由の ``hasattr`` 探査が
      ``ImportError`` を漏らすバグがあるため、dunder アクセス時には
      ``AttributeError`` に変換する。
    """
    import huggingface_hub as _hf_hub
    import torch

    original_hf_hub_download = _hf_hub.hf_hub_download

    def _hf_hub_download_compat(*args: Any, **kwargs: Any) -> Any:
        if "use_auth_token" in kwargs:
            token = kwargs.pop("use_auth_token")
            kwargs.setdefault("token", token)
        return original_hf_hub_download(*args, **kwargs)

    _hf_hub.hf_hub_download = _hf_hub_download_compat  # type: ignore[assignment]

    original_torch_load = torch.load

    def _torch_load_permissive(*args: Any, **kwargs: Any) -> Any:
        kwargs["weights_only"] = False
        return original_torch_load(*args, **kwargs)

    torch.load = _torch_load_permissive  # type: ignore[assignment]

    try:
        from speechbrain.utils import importutils as _sb_importutils

        original_lazy_getattr = _sb_importutils.LazyModule.__getattr__

        def _safe_lazy_getattr(self: Any, attr: str) -> Any:
            if attr.startswith("__"):
                try:
                    return original_lazy_getattr(self, attr)
                except ImportError as exc:
                    raise AttributeError(attr) from exc
            return original_lazy_getattr(self, attr)

        _sb_importutils.LazyModule.__getattr__ = _safe_lazy_getattr  # type: ignore[method-assign]
    except Exception:  # pragma: no cover - best effort compatibility
        pass


def _ensure_pyannote_ready() -> tuple[type[PyannotePipeline], Any]:
    """`pyannote.audio.Pipeline` クラスと `torch` モジュールを返す。

    パッチ適用と pyannote.audio の遅延 import を 1 回だけ行うことを保証する。
    返り値の torch は ``torch.cuda.is_available()`` / ``torch.device(...)`` に使う。
    """
    global _setup_done
    if not _setup_done:
        with _setup_lock:
            if not _setup_done:
                _apply_compat_patches()
                _setup_done = True
    import torch
    from pyannote.audio import Pipeline

    return Pipeline, torch


class PyannoteDiarizer:
    """Lightweight wrapper around a pyannote speaker-diarization pipeline."""

    def __init__(
        self,
        hf_token: str,
        *,
        device: str = "cpu",
        model: str = _DEFAULT_MODEL,
    ) -> None:
        if not hf_token:
            raise PermanentError(
                "HUGGINGFACE_TOKEN is required for pyannote diarization",
                step=_STEP,
            )

        Pipeline, torch = _ensure_pyannote_ready()

        if device == "cuda" and not torch.cuda.is_available():
            raise PermanentError(
                "CUDA device requested but not available for diarization",
                step=_STEP,
            )

        started = time.perf_counter()
        try:
            pipeline = Pipeline.from_pretrained(model, use_auth_token=hf_token)
        except OSError as exc:
            raise TransientError(
                f"failed to download diarization model '{model}': {exc}",
                step=_STEP,
            ) from exc
        except Exception as exc:
            # pyannote raises various exceptions when access terms are
            # not accepted or token is invalid — surface those as
            # permanent so the job loop stops retrying.
            raise PermanentError(
                f"failed to load diarization model '{model}': {exc}",
                step=_STEP,
            ) from exc

        if pipeline is None:
            raise PermanentError(
                f"Pipeline.from_pretrained returned None for '{model}'. "
                "Make sure the HF account has accepted the model terms at "
                "https://hf.co/pyannote/speaker-diarization-3.1",
                step=_STEP,
            )

        self._pipeline = pipeline.to(torch.device(device))
        self._device = device
        self._model = model

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        logger.info(
            "pyannote pipeline loaded: model=%s device=%s duration_ms=%d",
            model,
            device,
            elapsed_ms,
        )

    @property
    def model(self) -> str:
        return self._model

    def diarize(
        self,
        audio_path: Path,
        *,
        num_speakers: int | None = None,
        min_speakers: int | None = None,
        max_speakers: int | None = None,
    ) -> list[DiarizationTurn]:
        """Run diarization on a wav file and return flat speaker turns.

        Speaker count hints map to pyannote's corresponding pipeline
        kwargs and are forwarded only when provided.
        """
        kwargs: dict[str, Any] = {}
        if num_speakers is not None:
            kwargs["num_speakers"] = num_speakers
        if min_speakers is not None:
            kwargs["min_speakers"] = min_speakers
        if max_speakers is not None:
            kwargs["max_speakers"] = max_speakers

        started = time.perf_counter()
        try:
            annotation = self._pipeline(str(audio_path), **kwargs)
        except OSError as exc:
            raise TransientError(
                f"pyannote inference failed (I/O): {exc}",
                step=_STEP,
            ) from exc
        except Exception as exc:
            raise PermanentError(
                f"pyannote inference failed: {exc}",
                step=_STEP,
            ) from exc

        turns = _annotation_to_turns(annotation)
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        logger.info(
            "pyannote diarization done: turns=%d speakers=%d duration_ms=%d",
            len(turns),
            len({t.speaker_id for t in turns}),
            elapsed_ms,
        )
        return turns


def _annotation_to_turns(annotation: Any) -> list[DiarizationTurn]:
    """Convert a pyannote ``Annotation`` into a sorted list of turns."""
    turns: list[DiarizationTurn] = []
    for segment, _track, label in annotation.itertracks(yield_label=True):
        start_ms = int(float(segment.start) * 1000)
        end_ms = int(float(segment.end) * 1000)
        if end_ms <= start_ms:
            continue
        turns.append(
            DiarizationTurn(
                start_ms=start_ms,
                end_ms=end_ms,
                speaker_id=cast(str, label),
            )
        )
    turns.sort(key=lambda t: (t.start_ms, t.end_ms))
    return turns
