"""Emotion model infrastructure.

Public surface:

- ``DEFAULT_EMOTION_MODEL`` — production default model identifier.
- ``EmotionPredictor`` — runtime inference wrapper.
- ``EmotionRegressionModel`` / ``EmotionRegressionHead`` — wav2vec2 +
  regression head; reused by training scripts.
"""

from src.infra.emotion.constants import DEFAULT_EMOTION_MODEL
from src.infra.emotion.predictor import EmotionPredictor
from src.infra.emotion.wav2vec2_regression import (
    EmotionRegressionHead,
    EmotionRegressionModel,
)

__all__ = [
    "DEFAULT_EMOTION_MODEL",
    "EmotionPredictor",
    "EmotionRegressionHead",
    "EmotionRegressionModel",
]
