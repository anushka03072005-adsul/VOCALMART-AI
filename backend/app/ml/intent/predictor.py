"""Serves the intent classifier with NumPy.

Training uses PyTorch (train.py), but inference is one embedding average and two
small matrix multiplications, so the API does it with NumPy from an exported
.npz file. That keeps PyTorch, its start-up time and several hundred MB of
memory off the request path.
"""

import logging
import threading
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from app.core.config import settings
from app.ml.intent.featurize import features

log = logging.getLogger(__name__)


@dataclass
class IntentPrediction:
    intent: str
    confidence: float
    scores: dict[str, float]


class IntentPredictor:
    def __init__(self, npz_path: Path):
        with np.load(npz_path) as data:
            self.embedding = data["embedding"]
            self.w1, self.b1 = data["w1"], data["b1"]
            self.w2, self.b2 = data["w2"], data["b2"]
            self.labels: list[str] = [str(x) for x in data["labels"]]
            self.num_buckets = int(data["num_buckets"])
            self.metrics = {"held_out_accuracy": float(data["held_out_accuracy"])}

    def predict(self, text: str) -> IntentPrediction:
        ids = features(text, self.num_buckets)
        hidden = np.maximum(self.embedding[ids].mean(axis=0) @ self.w1.T + self.b1, 0.0)
        logits = hidden @ self.w2.T + self.b2
        probs = np.exp(logits - logits.max())
        probs /= probs.sum()
        best = int(probs.argmax())
        return IntentPrediction(
            intent=self.labels[best],
            confidence=float(probs[best]),
            scores={label: round(float(p), 4) for label, p in zip(self.labels, probs)},
        )


_predictor: IntentPredictor | None = None
_lock = threading.Lock()


def _ensure_exported(pt_path: Path) -> Path:
    """Return the .npz weights, exporting or training with PyTorch only if missing."""
    npz = pt_path.with_suffix(".npz")
    if npz.exists() and (not pt_path.exists() or npz.stat().st_mtime >= pt_path.stat().st_mtime):
        return npz
    if pt_path.exists():
        import torch

        from app.ml.intent.model import IntentClassifier, export_numpy

        checkpoint = torch.load(pt_path, map_location="cpu", weights_only=True)
        cfg = checkpoint["config"]
        model = IntentClassifier(
            num_classes=len(checkpoint["labels"]), num_buckets=cfg["num_buckets"], dim=cfg["dim"], hidden=cfg["hidden"]
        )
        model.load_state_dict(checkpoint["state_dict"])
        export_numpy(model, checkpoint["labels"], npz, checkpoint.get("metrics"))
        return npz
    from app.ml.intent.train import train

    log.info("No intent model at %s; training one now", pt_path)
    train(pt_path, verbose=False)
    return npz


def get_predictor() -> IntentPredictor:
    global _predictor
    if _predictor is None:
        with _lock:
            if _predictor is None:
                _predictor = IntentPredictor(_ensure_exported(Path(settings.intent_model_path)))
    return _predictor
