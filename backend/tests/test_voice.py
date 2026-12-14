import io

import numpy as np
import pytest
import soundfile as sf

from app.ml import asr
from app.ml.audio import AudioError, load_audio
from app.ml.intent.dataset import HELD_OUT
from app.ml.intent.predictor import get_predictor
from app.services.voice import extract_price, extract_quantity
from tests.conftest import auth_header


def wav_bytes(seconds=1.0, rate=44100, silent=False) -> bytes:
    t = np.linspace(0, seconds, int(rate * seconds), endpoint=False)
    audio = np.zeros_like(t) if silent else 0.3 * np.sin(2 * np.pi * 220 * t)
    buf = io.BytesIO()
    sf.write(buf, audio.astype(np.float32), rate, format="WAV")
    return buf.getvalue()


# ---------- model & parsing ----------

def test_intent_model_generalises_to_held_out_phrases():
    predictor = get_predictor()
    correct = sum(predictor.predict(text).intent == label for text, label in HELD_OUT)
    assert correct / len(HELD_OUT) >= 0.85


@pytest.mark.parametrize(
    "text,lo,hi",
    [
        ("shoes under 3000", None, 3000),
        ("laptops below 30,000 rupees", None, 30000),
        ("phones under 20k", None, 20000),
        ("shirts between 500 and 1500", 500, 1500),
        ("electronics above fifty thousand", 50000, None),
    ],
)
def test_price_extraction(text, lo, hi):
    got_lo, got_hi, _ = extract_price(text)
    assert got_lo == lo and got_hi == hi


def test_quantity_extraction():
    assert extract_quantity("add two of these") == 2
    assert extract_quantity("add 3 to cart") == 3
    assert extract_quantity("add this to my cart") == 1


def test_audio_preprocessing_resamples_and_rejects_silence():
    audio = load_audio(wav_bytes(seconds=1.0, rate=44100))
    assert audio.dtype == np.float32
    assert abs(len(audio) - 16000) < 400
    assert np.max(np.abs(audio)) == pytest.approx(0.95, abs=0.01)
    with pytest.raises(AudioError):
        load_audio(wav_bytes(silent=True))
    with pytest.raises(AudioError):
        load_audio(b"not audio")


# ---------- commands end to end ----------

def say(client, text, token=None, **ctx):
    headers = auth_header(token) if token else {}
    r = client.post("/api/voice/text", json={"text": text, **ctx}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def test_search_command_with_category_and_price(client, catalog_data):
    r = say(client, "show me electronics under 30000")
    assert r["intent"] == "search"
    assert r["action"]["url"] == "/products?category=electronics&max_price=30000"
    assert "Found 1 result" in r["speech"] and "Samsung Galaxy Smartphone" in r["speech"]
    # Results come back numbered, matching the results page, for "number one" follow-ups.
    assert "1: Samsung Galaxy Smartphone" in r["speech"] and "Say a number" in r["speech"]
    assert [p["slug"] for p in r["products"]] == ["samsung-galaxy-smartphone"]
    assert r["products"][0]["in_stock"] is True


def test_non_search_commands_return_no_products(client, catalog_data):
    assert say(client, "help")["products"] == []


def test_search_command_free_text(client, catalog_data):
    r = say(client, "search for running shoes")
    assert r["intent"] == "search"
    # "shoes" is recognised as the category; "running" stays as search text.
    assert r["action"]["url"] == "/products?q=running&category=shoes"
    assert "Nike Running Shoes" in r["speech"]


def test_cart_commands_require_sign_in(client, catalog_data):
    r = say(client, "add this to my cart", product_slug="lenovo-laptop")
    assert r["intent"] == "add_to_cart"
    assert r["action"]["url"] == "/login"


def test_add_view_remove_cart_by_voice(client, customer, catalog_data):
    token = customer[1]
    r = say(client, "add two of these to my cart", token, product_slug="cotton-casual-t-shirt")
    assert r["intent"] == "add_to_cart" and r["cart_updated"] is True
    assert "Added 2 Cotton Casual T-Shirt" in r["speech"]

    r = say(client, "add lenovo laptop to my cart", token)
    assert "Lenovo Laptop" in r["speech"] and r["cart_updated"]

    r = say(client, "what's in my cart", token)
    assert r["intent"] == "view_cart" and "2 Cotton Casual T-Shirt" in r["speech"]

    r = say(client, "remove the laptop from my cart", token)
    assert r["intent"] == "remove_from_cart" and "Removed Lenovo Laptop" in r["speech"]

    r = say(client, "go to checkout", token)
    assert r["intent"] == "checkout" and r["action"]["url"] == "/checkout"


def test_read_description_uses_current_product(client, catalog_data):
    r = say(client, "read the description", product_slug="lenovo-laptop")
    assert r["intent"] == "read_description"
    assert r["speech"].startswith("Lenovo Laptop. Category: Electronics.")
    r = say(client, "read the description")
    assert "Open a product first" in r["speech"]


def test_help_and_navigation(client, catalog_data):
    assert say(client, "what can i say")["intent"] == "help"
    assert say(client, "take me home")["action"]["url"] == "/"


def test_audio_command_endpoint(client, catalog_data, monkeypatch):
    class FakeTranscriber:
        def transcribe(self, audio, lang="en"):
            assert audio.dtype == np.float32
            return "show me shoes"

    monkeypatch.setattr(asr, "get_transcriber", lambda: FakeTranscriber())
    r = client.post(
        "/api/voice/command",
        files={"audio": ("cmd.wav", wav_bytes(), "audio/wav")},
        data={"path": "/"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["transcript"] == "show me shoes"
    assert r.json()["action"]["url"].startswith("/products?category=shoes")

    r = client.post("/api/voice/command", files={"audio": ("x.wav", wav_bytes(silent=True), "audio/wav")})
    assert r.status_code == 400


def test_transcribe_endpoint_returns_words_only(client, monkeypatch):
    class FakeTranscriber:
        def transcribe(self, audio, lang="en"):
            return "number two"

    monkeypatch.setattr(asr, "get_transcriber", lambda: FakeTranscriber())
    r = client.post("/api/voice/transcribe", files={"audio": ("s.wav", wav_bytes(), "audio/wav")})
    assert r.status_code == 200, r.text
    assert r.json() == {"transcript": "number two"}

    r = client.post("/api/voice/transcribe", files={"audio": ("s.wav", wav_bytes(silent=True), "audio/wav")})
    assert r.status_code == 400


def test_buy_with_a_budget_is_a_search_not_add_to_cart(client, catalog_data):
    r = say(client, "I want to buy a laptop and my budget is 50000 so can you show me any laptops in that range")
    assert r["intent"] == "search"
    # The only laptop costs more: say so, and offer the cheapest instead of a dead end.
    assert "don't have any" in r["speech"] and "Lenovo Laptop" in r["speech"]
    assert "sort=price_asc" in r["action"]["url"]


def test_navigation_words_are_not_search_terms(client, catalog_data):
    r = say(client, "go to shoes")
    assert r["intent"] == "search"
    assert r["action"]["url"] == "/products?category=shoes"


# ---------- languages and mishearings ----------

@pytest.fixture
def fresh_vocabulary(monkeypatch):
    from app.services import voice

    monkeypatch.setattr(voice, "_VOCAB", (0.0, []))


def test_replies_in_hindi_and_marathi(client, catalog_data):
    r = say(client, "show me electronics under 30000", lang="hi")
    assert r["intent"] == "search" and "नतीजे मिले" in r["speech"] and "रुपये" in r["speech"]
    r = say(client, "show me electronics under 30000", lang="mr")
    assert "निकाल मिळाले" in r["speech"]
    r = say(client, "read the description", product_slug="lenovo-laptop", lang="hi")
    assert "कीमत" in r["speech"]
    # English stays the default, and an unknown language is refused.
    assert "Found" in say(client, "show me electronics")["speech"]
    assert client.post("/api/voice/text", json={"text": "help", "lang": "fr"}).status_code == 422


def test_lakh_budget(client, catalog_data):
    assert extract_price("laptops under 1 lakh")[1] == 100000
    assert extract_price("phones under 1.5 lakh")[1] == 150000


def test_misheard_words_are_corrected(client, db, catalog_data, fresh_vocabulary):
    from app.services.voice import correct_text

    fixed, changes = correct_text(db, "show me a lap top")
    assert "laptop" in fixed
    fixed, changes = correct_text(db, "samsng phone")
    assert fixed.startswith("samsung") and ("samsng", "samsung") in changes
    # Words already known are left alone.
    assert correct_text(db, "nike running shoes")[1] == []


def test_vocabulary_endpoint(client, catalog_data, fresh_vocabulary):
    r = client.get("/api/voice/vocabulary")
    assert r.status_code == 200
    words = r.json()
    assert "samsung" in words and "laptop" in words
