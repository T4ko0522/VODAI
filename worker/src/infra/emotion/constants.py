"""Single source of truth for the production emotion model identifier."""

from __future__ import annotations

DEFAULT_EMOTION_MODEL = "models/emotion-ja-v5"
"""Production default emotion model.

The string is passed verbatim to ``Wav2Vec2Processor.from_pretrained`` and
``EmotionRegressionModel.from_pretrained``. Local relative paths are
resolved against the worker process cwd (typically the ``worker/``
directory). To run without the local FT artifact, override via the
``EMOTION_MODEL`` env var or ``--emotion-model`` CLI flag — the audeering
base model (``audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim``)
is a viable fallback that always resolves from Hugging Face Hub.

When promoting a new FT version to production, update this constant in
one place and the training registry will follow.
"""
