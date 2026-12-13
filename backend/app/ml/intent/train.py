"""Train the voice intent classifier.

    python -m app.ml.intent.train   # writes ml_artifacts/intent_classifier.pt and .npz

The .npz copy holds the same weights as plain arrays; the API serves from it
with NumPy, so answering a voice command never has to load PyTorch.
"""

import argparse
import random
from pathlib import Path

import torch
from torch import nn

from app.core.config import settings
from app.ml.intent.dataset import HELD_OUT, INTENTS, generate
from app.ml.intent.model import IntentClassifier, export_numpy


def accuracy(model: IntentClassifier, data: list[tuple[str, str]]) -> float:
    model.eval()
    with torch.no_grad():
        ids, offsets = model.encode_batch([t for t, _ in data])
        preds = model(ids, offsets).argmax(dim=1).tolist()
    return sum(INTENTS[p] == label for p, (_, label) in zip(preds, data)) / len(data)


def train(output: Path, epochs: int = 12, seed: int = 7, verbose: bool = True) -> dict:
    torch.manual_seed(seed)
    random.seed(seed)
    data = generate(per_intent=400, seed=13)
    split = int(len(data) * 0.9)
    train_set, val_set = data[:split], data[split:]

    model = IntentClassifier(num_classes=len(INTENTS))
    # Sparse embedding gradients need SparseAdam; the dense MLP uses Adam.
    sparse_opt = torch.optim.SparseAdam(list(model.embedding.parameters()), lr=0.01)
    dense_opt = torch.optim.Adam(model.classifier.parameters(), lr=0.01)
    loss_fn = nn.CrossEntropyLoss()
    label_ids = {name: i for i, name in enumerate(INTENTS)}

    for epoch in range(epochs):
        model.train()
        random.shuffle(train_set)
        total = 0.0
        for i in range(0, len(train_set), 64):
            batch = train_set[i : i + 64]
            ids, offsets = model.encode_batch([t for t, _ in batch])
            targets = torch.tensor([label_ids[l] for _, l in batch])
            sparse_opt.zero_grad()
            dense_opt.zero_grad()
            loss = loss_fn(model(ids, offsets), targets)
            loss.backward()
            sparse_opt.step()
            dense_opt.step()
            total += loss.item() * len(batch)
        if verbose:
            print(
                f"epoch {epoch + 1:2d}  loss {total / len(train_set):.4f}  "
                f"val {accuracy(model, val_set):.3f}  held-out {accuracy(model, HELD_OUT):.3f}"
            )

    metrics = {"val_accuracy": accuracy(model, val_set), "held_out_accuracy": accuracy(model, HELD_OUT)}
    output.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "state_dict": model.state_dict(),
            "labels": INTENTS,
            "config": {"num_buckets": model.num_buckets, "dim": 64, "hidden": 64},
            "metrics": metrics,
        },
        output,
    )
    export_numpy(model, INTENTS, output.with_suffix(".npz"), metrics)
    if verbose:
        print(f"saved {output}  {metrics}")
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=settings.intent_model_path)
    parser.add_argument("--epochs", type=int, default=12)
    args = parser.parse_args()
    train(Path(args.output), epochs=args.epochs)


if __name__ == "__main__":
    main()
