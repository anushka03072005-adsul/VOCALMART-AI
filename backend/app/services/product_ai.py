"""AI helpers for admins: attribute prediction from images and description drafts."""

from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.ml import vision
from app.ml.describe import get_generator
from app.models import Category
from app.services.catalog import category_attributes

# Attributes CLIP can judge from a photo, with the prompt used for each.
VISUAL_PROMPTS = {
    "material": "a photo of a product made of {label}",
    "color": "a photo of a {label} product",
    "brand": "a photo of a {label} product",
}


@dataclass
class AttributeGuess:
    value_slug: str
    value: str
    confidence: float
    method: str
    alternatives: list[dict] = field(default_factory=list)


@dataclass
class PredictionResult:
    predictions: dict[str, AttributeGuess]
    dominant_colors: list[dict]
    image: dict
    warnings: list[str]


def predict_attributes(db: Session, category: Category, image_bytes: bytes) -> PredictionResult:
    rgb = vision.decode_image(image_bytes)
    report = vision.image_report(rgb)
    colors = vision.dominant_colors(rgb)
    predictions: dict[str, AttributeGuess] = {}

    for ca in category_attributes(db, category):
        definition = ca.attribute_definition
        values = definition.values
        if not values or definition.slug not in VISUAL_PROMPTS:
            continue
        by_name = {v.value: v for v in values}

        if definition.slug == "color":
            # OpenCV: name the largest colour cluster from the allowed values.
            match = vision.nearest_color_name(colors[0][0], list(by_name))
            if match:
                name, conf = match
                alts = [
                    {"value": n, "confidence": c}
                    for rgb_c, _ in colors[1:]
                    if (m := vision.nearest_color_name(rgb_c, list(by_name))) and (n := m[0]) != name
                    for c in [m[1]]
                ]
                predictions["color"] = AttributeGuess(by_name[name].slug, name, conf, "opencv-kmeans", alts)
                continue

        ranked = vision.get_zero_shot().classify(rgb, list(by_name), VISUAL_PROMPTS[definition.slug])
        best, prob = ranked[0]
        predictions[definition.slug] = AttributeGuess(
            by_name[best].slug,
            best,
            round(prob, 3),
            "clip-zero-shot",
            [{"value": v, "confidence": round(p, 3)} for v, p in ranked[1:3]],
        )

    return PredictionResult(
        predictions=predictions,
        dominant_colors=[
            {"rgb": list(c), "hex": "#{:02x}{:02x}{:02x}".format(*c), "share": round(s, 3)} for c, s in colors
        ],
        image={"width": report.width, "height": report.height, "sharpness": report.sharpness,
               "brightness": report.brightness},
        warnings=report.warnings,
    )


def _template_description(name: str, category: str, attributes: dict[str, str]) -> str:
    feats = ", ".join(f"{k.lower()} {v}" for k, v in attributes.items())
    text = f"{name} from our {category.lower()} range"
    return text + (f", featuring {feats}." if feats else ".")


def generate_description(name: str, category: str, attributes: dict[str, str], notes: str | None = None) -> dict:
    """Draft a description. Falls back to a template if the model output is unusable."""
    features = "; ".join(f"{k}: {v}" for k, v in attributes.items()) or "none listed"
    prompt = (
        "Write an appealing two-sentence product description for an online store. "
        "Only mention the facts given.\n"
        f"Product: {name}\nCategory: {category}\nFeatures: {features}\n"
        + (f"Notes: {notes}\n" if notes else "")
        + "Description:"
    )
    text = get_generator().generate(prompt)
    source = "model"
    # Small models sometimes echo the name or return a fragment.
    if len(text) < 40 or text.lower().strip(". ") == name.lower():
        text, source = _template_description(name, category, attributes), "template"
    if not text.endswith((".", "!", "?")):
        text += "."
    return {"description": text, "source": source}
