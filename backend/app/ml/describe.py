"""Product description generation with an instruction-tuned seq2seq model (Flan-T5)."""

import threading

from app.core.config import settings


class DescriptionGenerator:
    def __init__(self, model_name: str):
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

        self.torch = torch
        self.tokenizer = AutoTokenizer.from_pretrained(model_name)
        self.model = AutoModelForSeq2SeqLM.from_pretrained(model_name).eval()

    def generate(self, prompt: str) -> str:
        with self.torch.no_grad():
            inputs = self.tokenizer(prompt, return_tensors="pt", truncation=True, max_length=512)
            output = self.model.generate(
                **inputs,
                max_new_tokens=120,
                num_beams=4,
                no_repeat_ngram_size=3,
                early_stopping=True,
            )
        return self.tokenizer.decode(output[0], skip_special_tokens=True).strip()


_generator: DescriptionGenerator | None = None
_lock = threading.Lock()


def get_generator():
    global _generator
    if _generator is None:
        with _lock:
            if _generator is None:
                _generator = DescriptionGenerator(settings.description_model)
    return _generator


def set_generator(generator) -> None:
    global _generator
    _generator = generator
