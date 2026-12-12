"""fastText-style intent classifier.

Text is turned into hashed n-gram ids (word unigrams, word bigrams and
character trigrams), averaged by an EmbeddingBag and classified by a small MLP.
Hashing needs no vocabulary file, and character trigrams give unseen or
misspelled words (common in speech transcripts) useful features.
"""

import re
import zlib

import torch
from torch import nn

TOKEN_RE = re.compile(r"[a-z0-9']+")


def tokenize(text: str) -> list[str]:
    return TOKEN_RE.findall(text.lower())


def features(text: str, num_buckets: int) -> list[int]:
    words = tokenize(text)
    grams = [f"w:{w}" for w in words]
    grams += [f"b:{a}_{b}" for a, b in zip(words, words[1:])]
    for w in words:
        padded = f"<{w}>"
        grams += [f"c:{padded[i:i + 3]}" for i in range(len(padded) - 2)]
    if not grams:
        grams = ["<empty>"]
    # crc32 is stable across processes, unlike Python's hash().
    return [zlib.crc32(g.encode()) % num_buckets for g in grams]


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
