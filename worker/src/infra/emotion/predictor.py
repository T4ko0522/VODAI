"""Runtime emotion inference wrapper around the wav2vec2 regression model."""

from __future__ import annotations

import logging
import time
from typing import cast

import numpy as np
import torch
from transformers import Wav2Vec2Processor

from src.domain.emotion import EmotionValue
from src.errors import PermanentError, TransientError
from src.infra.emotion.constants import DEFAULT_EMOTION_MODEL
from src.infra.emotion.wav2vec2_regression import EmotionRegressionModel

logger = logging.getLogger(__name__)

_SAMPLING_RATE = 16000


class EmotionPredictor:
    """Loads emotion model and predicts AVD values from audio chunks."""

    def __init__(
        self,
        model_name: str = DEFAULT_EMOTION_MODEL,
        device: str = "cpu",
    ) -> None:
        self._device = device
        self._model_name = model_name
        step = "emotion_model_load"

        if device == "cuda" and not torch.cuda.is_available():
            raise PermanentError(
                "CUDA device requested but not available. "
                "Set EMOTION_DEVICE=cpu or install CUDA drivers.",
                step=step,
            )

        started = time.perf_counter()
        try:
            self._processor = Wav2Vec2Processor.from_pretrained(model_name)
            _loaded = EmotionRegressionModel.from_pretrained(model_name)
        except OSError as exc:
            raise TransientError(
                f"failed to download emotion model '{model_name}': {exc}",
                step=step,
            ) from exc

        if _loaded is None:
            # PyannoteDiarizer 同様、None が返ってきた場合は明示的に
            # PermanentError として扱う（再試行しても同じ結果になる）。
            raise PermanentError(
                f"emotion model '{model_name}' loaded as None",
                step=step,
            )

        self._model = cast(EmotionRegressionModel, _loaded.to(device))  # ty: ignore[invalid-argument-type]
        self._model.eval()

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        logger.info(
            "emotion model loaded: model=%s device=%s duration_ms=%d",
            model_name,
            device,
            elapsed_ms,
        )

    @property
    def model_name(self) -> str:
        return self._model_name

    def predict(self, signal: np.ndarray) -> EmotionValue:
        """Predict AVD emotion values from a 16kHz float32 audio signal.

        Args:
            signal: 1-D numpy array, float32, 16kHz sample rate.

        Returns:
            EmotionValue with arousal, dominance, valence in [0, 1].
        """
        y = self._processor(signal, sampling_rate=_SAMPLING_RATE)
        y = np.array(y["input_values"][0], dtype=np.float32).reshape(1, -1)
        tensor = torch.from_numpy(y).to(self._device)

        with torch.no_grad():
            logits = self._model(tensor)[1]

        values = logits.detach().cpu().numpy()[0]
        return EmotionValue(
            arousal=float(np.clip(values[0], 0.0, 1.0)),
            dominance=float(np.clip(values[1], 0.0, 1.0)),
            valence=float(np.clip(values[2], 0.0, 1.0)),
        )
