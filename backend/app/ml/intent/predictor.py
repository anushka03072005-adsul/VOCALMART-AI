import logging
import threading
from dataclasses import dataclass
from pathlib import Path

from app.core.config import settings

log = logging.getLogger(__name__)


@dataclass
class IntentPrediction:
    intent: str
    confidence: float
    scores: dict[str, float]


class IntentPredictor:
    def __init__(self, path: Path):
        import torch

        from app.ml.intent.model import IntentClassifier

        checkpoint = torch.load(path, map_location="cpu", weights_only=True)
        cfg = checkpoint["config"]
        self.labels: list[str] = checkpoint["labels"]
        self.model = IntentClassifier(
            num_classes=len(self.labels), num_buckets=cfg["num_buckets"], dim=cfg["dim"], hidden=cfg["hidden"]
        )
        self.model.load_state_dict(checkpoint["state_dict"])
        self.model.eval()
        self.metrics = checkpoint.get("metrics", {})

    def predict(self, text: str) -> IntentPrediction:
        import torch

        with torch.no_grad():
            ids, offsets = self.model.encode_batch([text])
            probs = torch.softmax(self.model(ids, offsets), dim=1)[0].tolist()
        best = max(range(len(probs)), key=probs.__getitem__)
        return IntentPrediction(
            intent=self.labels[best],
            confidence=probs[best],
            scores={label: round(p, 4) for label, p in zip(self.labels, probs)},
        )


_predictor: IntentPredictor | None = None
_lock = threading.Lock()


def get_predictor() -> IntentPredictor:
    """Load the trained model, training it first if no checkpoint exists yet."""
    global _predictor
    if _predictor is None:
        with _lock:
            if _predictor is None:
                path = Path(settings.intent_model_path)
                if not path.exists():
                    from app.ml.intent.train import train

                    log.info("No intent model at %s; training one now", path)
                    train(path, verbose=False)
                _predictor = IntentPredictor(path)
    return _predictor
