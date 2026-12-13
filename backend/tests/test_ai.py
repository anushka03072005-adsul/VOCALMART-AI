import io
import re
import zlib

import numpy as np
import pytest
from PIL import Image

from app.core.config import settings
from app.ml import embeddings, vision
from app.ml import describe
from app.models import ProductEmbedding
from app.services import semantic
from tests.conftest import auth_header

SYNONYMS = {"computer": "laptop", "notebook": "laptop", "coding": "programming", "mobile": "smartphone",
            "footwear": "shoes", "jogging": "running"}


class FakeEmbedder:
    """Deterministic bag-of-words vectors with a tiny synonym table."""

    model_name = "fake-embedder"
    dims = 384

    def embed(self, texts):
        out = []
        for t in texts:
            v = np.zeros(self.dims)
            for w in re.findall(r"[a-z]+", t.lower()):
                w = SYNONYMS.get(w, w)
                v[zlib.crc32(w.encode()) % self.dims] += 1
            n = np.linalg.norm(v)
            out.append((v / n if n else v).tolist())
        return out


@pytest.fixture()
def fake_embedder():
    embeddings.set_embedder(FakeEmbedder())
    yield
    embeddings.set_embedder(None)


def test_indexing_skips_unchanged_products(db, catalog_data, fake_embedder):
    assert semantic.index_all(db) == 4
    assert db.query(ProductEmbedding).count() == 4
    assert semantic.index_all(db) == 0  # nothing changed

    laptop = catalog_data["lenovo-laptop"]
    laptop.description = "A new description"
    db.commit()
    assert semantic.index_all(db) == 1


def test_semantic_search_finds_meaning_not_words(client, db, catalog_data, fake_embedder):
    semantic.index_all(db)
    # No product contains "computer" or "coding"...
    assert client.get("/api/products", params={"q": "computer coding"}).json()["total"] in (0, 1)
    r = client.get("/api/products", params={"q": "notebook computer for coding", "semantic": "true"}).json()
    assert r["items"][0]["slug"] == "lenovo-laptop"

    # ...and keyword search with no hits falls back to semantic ranking.
    r = client.get("/api/products", params={"q": "jogging footwear"}).json()
    assert r["items"][0]["slug"] == "nike-running-shoes"

    # Filters still apply on top of semantic ranking.
    r = client.get("/api/products", params={"q": "notebook computer", "semantic": "true", "max_price": 1000}).json()
    assert all(float(p["price"]) <= 1000 for p in r["items"])


def test_voice_search_uses_semantic_fallback(client, db, catalog_data, fake_embedder):
    semantic.index_all(db)
    # No product mentions both a laptop and "coding", so keyword search finds nothing.
    r = client.post("/api/voice/text", json={"text": "find a notebook for coding"}).json()
    assert r["intent"] == "search"
    assert "Lenovo Laptop" in r["speech"]
    assert "semantic=true" in r["action"]["url"]


def test_semantic_fallback_skipped_until_model_loaded(client, db, catalog_data, monkeypatch):
    """A voice reply never waits for the language model to load."""
    started = []
    monkeypatch.setattr(embeddings, "warm_embedder_in_background", lambda: started.append(True))
    monkeypatch.setattr(settings, "semantic_autoload", True)
    embeddings.set_embedder(None)
    r = client.post("/api/voice/text", json={"text": "find something for coding"}).json()
    assert "Found 0 results" in r["speech"] and "semantic" not in r["action"]["url"]
    assert started == [True]  # but it starts loading for next time


def test_semantic_model_not_loaded_unless_enabled(client, db, catalog_data, monkeypatch):
    started = []
    monkeypatch.setattr(embeddings, "warm_embedder_in_background", lambda: started.append(True))
    monkeypatch.setattr(settings, "semantic_autoload", False)
    embeddings.set_embedder(None)
    client.post("/api/voice/text", json={"text": "find something for coding"})
    assert started == []


def _png(color, size=(600, 600), square=True) -> bytes:
    img = Image.new("RGB", size, (255, 255, 255))
    if square:
        w, h = size
        for x in range(w // 4, 3 * w // 4):
            for y in range(h // 4, 3 * h // 4):
                img.putpixel((x, y), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_dominant_color_ignores_white_background():
    rgb = vision.decode_image(_png((200, 30, 30)))
    colors = vision.dominant_colors(rgb)
    name, conf = vision.nearest_color_name(colors[0][0], ["Black", "White", "Blue", "Red"])
    assert name == "Red" and conf > 0.5


def test_image_report_flags_small_blurry_images():
    small = vision.decode_image(_png((0, 0, 0), size=(200, 200), square=False))
    report = vision.image_report(small)
    assert any("small" in w for w in report.warnings)
    assert any("blurry" in w for w in report.warnings)


class FakeClip:
    def classify(self, rgb, labels, template):
        ranked = [(l, 0.8 if l == "Mesh" else 0.1) for l in labels]
        return sorted(ranked, key=lambda x: -x[1])


def test_predict_attributes_endpoint(client, admin, catalog_data):
    vision.set_zero_shot(FakeClip())
    try:
        shoes_id = client.get("/api/categories/shoes").json()["id"]
        r = client.post(
            "/api/admin/ai/predict-attributes",
            headers=auth_header(admin[1]),
            data={"category_id": shoes_id},
            files={"file": ("shoe.png", _png((20, 40, 190)), "image/png")},
        )
        assert r.status_code == 200, r.text
        preds = r.json()["predictions"]
        assert preds["color"]["value_slug"] == "blue" and preds["color"]["method"] == "opencv-kmeans"
        assert preds["material"]["value_slug"] == "mesh" and preds["material"]["method"] == "clip-zero-shot"
        assert "size" not in preds  # sizes can't be judged from a photo

        r = client.post("/api/admin/ai/predict-attributes", headers=auth_header(admin[1]),
                        data={"category_id": shoes_id}, files={"file": ("x.png", b"garbage", "image/png")})
        assert r.status_code == 400
    finally:
        vision.set_zero_shot(None)


class FakeGenerator:
    def __init__(self, text):
        self.text = text
        self.prompts = []

    def generate(self, prompt):
        self.prompts.append(prompt)
        return self.text


def test_generate_description(client, admin, catalog_data):
    shoes_id = client.get("/api/categories/shoes").json()["id"]
    gen = FakeGenerator("Lightweight black mesh running shoes built for daily runs and long walks")
    describe.set_generator(gen)
    try:
        body = {"name": "Trail Runner", "category_id": shoes_id, "attributes": {"Color": "Black", "Material": "Mesh"}}
        r = client.post("/api/admin/ai/generate-description", headers=auth_header(admin[1]), json=body)
        assert r.status_code == 200
        assert r.json() == {
            "description": "Lightweight black mesh running shoes built for daily runs and long walks.",
            "source": "model",
        }
        assert "Color: Black; Material: Mesh" in gen.prompts[0]

        describe.set_generator(FakeGenerator("Trail Runner"))  # unusable echo
        r = client.post("/api/admin/ai/generate-description", headers=auth_header(admin[1]), json=body)
        assert r.json()["source"] == "template"
        assert r.json()["description"] == "Trail Runner from our shoes range, featuring color Black, material Mesh."
    finally:
        describe.set_generator(None)
