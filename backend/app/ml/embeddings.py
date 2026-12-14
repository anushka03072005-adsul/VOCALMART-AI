"""Sentence embeddings for semantic search (MiniLM via transformers, mean pooling)."""

import threading
from typing import Protocol

from app.core.config import settings


class Embedder(Protocol):
    model_name: str

    def embed(self, texts: list[str]) -> list[list[float]]: ...


class TransformerEmbedder:
    def __init__(self, model_name: str):
        import torch
        from transformers import AutoModel, AutoTokenizer

        self.model_name = model_name
        self.torch = torch
        self.tokenizer = AutoTokenizer.from_pretrained(model_name)
        self.model = AutoModel.from_pretrained(model_name).eval()

    def embed(self, texts: list[str]) -> list[list[float]]:
        torch = self.torch
        with torch.no_grad():
            batch = self.tokenizer(texts, padding=True, truncation=True, max_length=256, return_tensors="pt")
            output = self.model(**batch).last_hidden_state
            mask = batch["attention_mask"].unsqueeze(-1).float()
            pooled = (output * mask).sum(1) / mask.sum(1).clamp(min=1e-9)
            normalised = torch.nn.functional.normalize(pooled, p=2, dim=1)
        return normalised.tolist()


_embedder: Embedder | None = None
_lock = threading.Lock()
_warming = threading.Event()


def get_embedder() -> Embedder:
    global _embedder
    if _embedder is None:
        with _lock:
            if _embedder is None:
                _embedder = TransformerEmbedder(settings.embedding_model)
    return _embedder


def embedder_ready() -> bool:
    """Whether the model is loaded, so a request can use it without waiting."""
    return _embedder is not None


def warm_embedder_in_background() -> None:
    """Start loading the model without blocking; later requests can then use it."""
    if _embedder is None and not _warming.is_set():
        _warming.set()
        threading.Thread(target=_warm, name="embedder-warm", daemon=True).start()


def _warm() -> None:
    try:
        get_embedder()
    except Exception:  # missing ML packages or no network: keyword search still works
        _warming.clear()


def set_embedder(embedder: Embedder | None) -> None:
    """Swap the embedder (used by tests)."""
    global _embedder
    _embedder = embedder
