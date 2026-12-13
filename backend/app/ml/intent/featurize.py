"""Text features for the intent classifier, shared by training (PyTorch) and
serving (NumPy). Kept free of torch so the API can classify without importing it.

Text is turned into hashed n-gram ids: word unigrams, word bigrams and
character trigrams. Hashing needs no vocabulary file, and character trigrams
give unseen or misspelled words (common in speech transcripts) useful features.
"""

import re
import zlib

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
