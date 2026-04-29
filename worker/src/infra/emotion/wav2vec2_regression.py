"""wav2vec2 + regression head for dimensional emotion (Arousal / Valence / Dominance).

The architecture is shared between runtime inference (``EmotionPredictor``)
and the FT training pipeline. Both classes are public so the training
package can ``from_pretrained`` the same architecture without reaching
into private implementation details.
"""

from __future__ import annotations

import torch
import torch.nn as nn
from transformers import Wav2Vec2Config
from transformers.models.wav2vec2.modeling_wav2vec2 import (
    Wav2Vec2Model,
    Wav2Vec2PreTrainedModel,
)


class EmotionRegressionHead(nn.Module):
    """Three-layer regression head emitting AVD continuous values."""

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


class EmotionRegressionModel(Wav2Vec2PreTrainedModel):
    """wav2vec2 backbone + EmotionRegressionHead for dimensional emotion."""

    _tied_weights_keys: list[str] = []

    def __init__(self, config: Wav2Vec2Config) -> None:
        super().__init__(config)
        self.wav2vec2 = Wav2Vec2Model(config)
        self.classifier = EmotionRegressionHead(config)
        self.post_init()

    def forward(self, input_values: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        outputs = self.wav2vec2(input_values)
        hidden_states = outputs[0]
        hidden_states = torch.mean(hidden_states, dim=1)
        logits = self.classifier(hidden_states)
        return hidden_states, logits
