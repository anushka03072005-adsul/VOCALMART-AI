"""fastText-style intent classifier: hashed n-grams (see featurize.py) averaged
by an EmbeddingBag and classified by a small MLP. Trained with PyTorch; served
with NumPy (see export_numpy and predictor.py)."""

from pathlib import Path

import numpy as np
import torch
from torch import nn

from app.ml.intent.featurize import features, tokenize  # noqa: F401  (re-exported)


class IntentClassifier(nn.Module):
    def __init__(self, num_classes: int, num_buckets: int = 2**16, dim: int = 64, hidden: int = 64, dropout: float = 0.2):
        super().__init__()
        self.num_buckets = num_buckets
        # sparse=True: each step only updates the rows that were used.
        self.embedding = nn.EmbeddingBag(num_buckets, dim, mode="mean", sparse=True)
        self.classifier = nn.Sequential(
            nn.Dropout(dropout),
            nn.Linear(dim, hidden),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(hidden, num_classes),
        )

    def forward(self, ids: torch.Tensor, offsets: torch.Tensor) -> torch.Tensor:
        return self.classifier(self.embedding(ids, offsets))

    def encode_batch(self, texts: list[str]) -> tuple[torch.Tensor, torch.Tensor]:
        ids: list[int] = []
        offsets: list[int] = []
        for t in texts:
            offsets.append(len(ids))
            ids.extend(features(t, self.num_buckets))
        return torch.tensor(ids, dtype=torch.long), torch.tensor(offsets, dtype=torch.long)


def export_numpy(model: IntentClassifier, labels: list[str], path: Path, metrics: dict | None = None) -> None:
    """Save the weights as plain arrays, so serving needs only NumPy."""
    first, second = model.classifier[1], model.classifier[4]
    np.savez_compressed(
        path,
        embedding=model.embedding.weight.detach().numpy().astype(np.float32),
        w1=first.weight.detach().numpy(),
        b1=first.bias.detach().numpy(),
        w2=second.weight.detach().numpy(),
        b2=second.bias.detach().numpy(),
        labels=np.array(labels),
        num_buckets=np.array(model.num_buckets),
        held_out_accuracy=np.array((metrics or {}).get("held_out_accuracy", -1.0)),
    )
