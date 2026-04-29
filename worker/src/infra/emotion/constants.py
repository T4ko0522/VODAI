"""Single source of truth for the production emotion model identifier."""

from __future__ import annotations

from pathlib import Path

# Resolve the production FT model path against the worker package root so the
# default works regardless of the process cwd (CLI launched from repo root,
# systemd / supervisord under arbitrary WorkingDirectory, etc). When the
# package is installed as a wheel ``__file__`` lives under site-packages —
# the resulting path will not exist, but that is the expected case where
# operators must override via ``EMOTION_MODEL`` / ``--emotion-model`` because
# FT artefacts are deployed separately from the wheel.
_WORKER_ROOT = Path(__file__).resolve().parents[3]

DEFAULT_EMOTION_MODEL: str = str(_WORKER_ROOT / "models" / "emotion-ja-v5")
"""Production default emotion model (absolute path to ``worker/models/emotion-ja-v5``).

The string is passed verbatim to ``Wav2Vec2Processor.from_pretrained`` and
``EmotionRegressionModel.from_pretrained``. To run without the local FT
artifact, override via the ``EMOTION_MODEL`` env var or
``--emotion-model`` CLI flag — the audeering base model
(``audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim``) is a viable
fallback that always resolves from Hugging Face Hub.

When promoting a new FT version to production, update this constant in
one place and the training registry will follow.
"""
