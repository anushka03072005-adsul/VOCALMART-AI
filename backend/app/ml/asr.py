"""Speech recognition with OpenAI Whisper through Hugging Face transformers."""

import logging
import threading

import numpy as np

from app.core.config import settings
from app.ml.audio import SAMPLE_RATE

log = logging.getLogger(__name__)


class Transcriber:
    def __init__(self, model_name: str):
        from transformers import pipeline

        log.info("Loading Whisper model %s", model_name)
        self.pipe = pipeline("automatic-speech-recognition", model=model_name, device="cpu")

    def transcribe(self, audio: np.ndarray, lang: str = "en") -> str:
        language = {"en": "english", "hi": "hindi", "mr": "marathi"}.get(lang, "english")
        result = self.pipe(
            # Copy: the pipeline mutates its input dict.
            {"raw": audio.copy(), "sampling_rate": SAMPLE_RATE},
            generate_kwargs={"language": language, "task": "transcribe"},
        )
        return result["text"].strip()


_transcriber: Transcriber | None = None
_lock = threading.Lock()


def get_transcriber() -> Transcriber:
    global _transcriber
    if _transcriber is None:
        with _lock:
            if _transcriber is None:
                _transcriber = Transcriber(settings.whisper_model)
    return _transcriber
