"""Computer vision helpers: OpenCV image analysis and CLIP zero-shot classification."""

import threading
from dataclasses import dataclass

import numpy as np

from app.core.config import settings
from app.ml.errors import ImageError  # noqa: F401  (re-exported)

# Reference colours (RGB) for naming dominant colours.
NAMED_COLORS: dict[str, tuple[int, int, int]] = {
    "black": (20, 20, 20), "white": (240, 240, 240), "grey": (128, 128, 128), "gray": (128, 128, 128),
    "red": (200, 30, 30), "blue": (30, 60, 200), "navy": (20, 30, 90), "green": (40, 150, 60),
    "yellow": (240, 210, 40), "orange": (240, 130, 30), "pink": (240, 140, 180), "purple": (120, 50, 160),
    "brown": (120, 75, 40), "beige": (220, 200, 160), "silver": (190, 190, 195), "gold": (210, 170, 60),
}


@dataclass
class ImageReport:
    width: int
    height: int
    sharpness: float
    brightness: float
    warnings: list[str]


def decode_image(data: bytes) -> np.ndarray:
    """Decode bytes into an RGB uint8 array."""
    import cv2

    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ImageError("Could not read the image. Upload a JPEG, PNG or WebP file.")
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)


def image_report(rgb: np.ndarray) -> ImageReport:
    import cv2

    h, w = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(gray.mean())
    warnings = []
    if min(w, h) < 400:
        warnings.append(f"Image is small ({w}×{h}); 800×800 or larger looks better.")
    if sharpness < 60:
        warnings.append("Image looks blurry.")
    if brightness < 50:
        warnings.append("Image is very dark.")
    elif brightness > 235:
        warnings.append("Image is very bright or washed out.")
    return ImageReport(w, h, round(sharpness, 1), round(brightness, 1), warnings)


def _foreground_pixels(rgb: np.ndarray) -> np.ndarray:
    """Pixels from the central region, ignoring near-white studio backgrounds."""
    h, w = rgb.shape[:2]
    center = rgb[h // 6 : h - h // 6, w // 6 : w - w // 6].reshape(-1, 3)
    not_background = center[(center.min(axis=1) < 235)]
    return not_background if len(not_background) > 100 else center


def dominant_colors(rgb: np.ndarray, k: int = 3) -> list[tuple[tuple[int, int, int], float]]:
    """k-means in LAB space; returns (RGB colour, share of pixels), largest first."""
    import cv2

    pixels = _foreground_pixels(rgb)
    if len(pixels) > 20000:
        idx = np.random.default_rng(0).choice(len(pixels), 20000, replace=False)
        pixels = pixels[idx]
    lab = cv2.cvtColor(pixels.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    k = min(k, len(lab))
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0)
    _, labels, centers = cv2.kmeans(lab, k, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
    counts = np.bincount(labels.flatten(), minlength=k)
    rgb_centers = cv2.cvtColor(centers.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_LAB2RGB).reshape(-1, 3)
    order = np.argsort(-counts)
    return [(tuple(int(c) for c in rgb_centers[i]), float(counts[i] / counts.sum())) for i in order]


def _lab(rgb: tuple[int, int, int]) -> np.ndarray:
    import cv2

    return cv2.cvtColor(np.uint8([[rgb]]), cv2.COLOR_RGB2LAB)[0, 0].astype(np.float32)


def nearest_color_name(rgb: tuple[int, int, int], candidates: list[str]) -> tuple[str, float] | None:
    """Closest candidate colour name (by LAB distance) with a 0-1 confidence."""
    known = [c for c in candidates if c.lower() in NAMED_COLORS]
    if not known:
        return None
    target = _lab(rgb)
    dists = {c: float(np.linalg.norm(target - _lab(NAMED_COLORS[c.lower()]))) for c in known}
    best = min(dists, key=dists.get)
    confidence = max(0.0, 1 - dists[best] / 120)
    return best, round(confidence, 3)


class ZeroShotClassifier:
    """CLIP: scores an image against text labels without task-specific training."""

    def __init__(self, model_name: str):
        import torch
        from transformers import CLIPModel, CLIPProcessor

        self.torch = torch
        self.model = CLIPModel.from_pretrained(model_name).eval()
        self.processor = CLIPProcessor.from_pretrained(model_name)

    def classify(self, rgb: np.ndarray, labels: list[str], template: str) -> list[tuple[str, float]]:
        from PIL import Image

        prompts = [template.format(label=l) for l in labels]
        inputs = self.processor(text=prompts, images=Image.fromarray(rgb), return_tensors="pt", padding=True)
        with self.torch.no_grad():
            probs = self.model(**inputs).logits_per_image.softmax(dim=1)[0].tolist()
        return sorted(zip(labels, probs), key=lambda x: -x[1])


_clip: ZeroShotClassifier | None = None
_lock = threading.Lock()


def get_zero_shot() -> ZeroShotClassifier:
    global _clip
    if _clip is None:
        with _lock:
            if _clip is None:
                _clip = ZeroShotClassifier(settings.vision_model)
    return _clip


def set_zero_shot(classifier) -> None:
    global _clip
    _clip = classifier
