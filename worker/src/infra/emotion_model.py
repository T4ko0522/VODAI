"""Emotion detection model wrapper (audeering wav2vec2)."""

from __future__ import annotations

import logging
import time
from typing import cast

import numpy as np
import torch
import torch.nn as nn
from transformers import Wav2Vec2Config, Wav2Vec2Processor
from transformers.models.wav2vec2.modeling_wav2vec2 import (
    Wav2Vec2Model,
    Wav2Vec2PreTrainedModel,
)

from src.domain.emotion import EmotionValue
from src.errors import PermanentError, TransientError

logger = logging.getLogger(__name__)

_DEFAULT_MODEL = "audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim"
_SAMPLING_RATE = 16000


class _RegressionHead(nn.Module):
    """Regression head for AVD prediction."""

    def __init__(self, config: Wav2Vec2Config) -> None:
        super().__init__()
        self.dense = nn.Linear(config.hidden_size, config.hidden_size)
        self.dropout = nn.Dropout(config.final_dropout)
        self.out_proj = nn.Linear(config.hidden_size, config.num_labels)

    def forward(self, features: torch.Tensor) -> torch.Tensor:
        x = self.dropout(features)
        x = self.dense(x)
        x = torch.tanh(x)
        x = self.dropout(x)
        return self.out_proj(x)


class _EmotionModel(Wav2Vec2PreTrainedModel):
    """wav2vec2 model with regression head for dimensional emotion."""

    _tied_weights_keys: list[str] = []

    def __init__(self, config: Wav2Vec2Config) -> None:
        super().__init__(config)
        self.wav2vec2 = Wav2Vec2Model(config)
        self.classifier = _RegressionHead(config)
        self.post_init()

    def forward(self, input_values: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        outputs = self.wav2vec2(input_values)
        hidden_states = outputs[0]
        hidden_states = torch.mean(hidden_states, dim=1)
        logits = self.classifier(hidden_states)
        return hidden_states, logits


class EmotionPredictor:
    """Loads emotion model and predicts AVD values from audio chunks."""

    def __init__(
        self,
        model_name: str = _DEFAULT_MODEL,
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
            _loaded = _EmotionModel.from_pretrained(model_name)
        except OSError as exc:
            raise TransientError(
                f"failed to download emotion model '{model_name}': {exc}",
                step=step,
            ) from exc

        self._model = cast(_EmotionModel, _loaded.to(device))  # ty: ignore[invalid-argument-type]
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
