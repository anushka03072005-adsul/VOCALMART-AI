"""Turns a transcript into an action: intent classification + slot extraction."""

import re
from dataclasses import dataclass, field
from decimal import Decimal
from urllib.parse import urlencode

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AttributeDefinition, AttributeValue, Category, User
from app.services import cart as cart_service
from app.services import catalog
from app.services.accessibility import format_price_spoken

CONFIDENCE_THRESHOLD = 0.45

HELP_TEXT = (
    "You can say things like: search for running shoes, show me electronics under 30000, "
    "add this to my cart, what's in my cart, read the description, go to checkout, or show my orders."
)

NUMBER_WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "couple": 2, "pair": 2, "three": 3, "four": 4,
    "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
}
TENS = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60,
    "seventy": 70, "eighty": 80, "ninety": 90, "hundred": 100,
}
CATEGORY_SYNONYMS = {
    "clothes": "clothing", "apparel": "clothing", "shirts": "clothing", "t-shirts": "clothing",
    "footwear": "shoes", "sneakers": "shoes", "gadgets": "electronics", "phones": "electronics",
    "laptops": "electronics", "mobiles": "electronics",
    "kitchen": "home-kitchen", "cookware": "home-kitchen", "home": "home-kitchen", "appliances": "home-kitchen",
    "makeup": "beauty", "skincare": "beauty", "cosmetics": "beauty", "beauty": "beauty",
    "bags": "bags-accessories", "accessories": "bags-accessories",
}
# Synonyms that only name a category; other synonyms ("laptops", "bags") are
# also kept as search words.
CATEGORY_ONLY_WORDS = {
    "footwear", "clothes", "apparel", "gadgets", "kitchen", "cookware", "home", "appliances",
    "makeup", "skincare", "cosmetics", "beauty", "accessories",
}
# Words that carry the command rather than the thing being searched for.
COMMAND_WORDS = set(
    """
    search searching for find show me i want looking look up do you have browse open please can
    could you hey vocamart ok um need get list of some any in stock what see the a an to my is are
    i'm am would like add put buy cart basket bag into remove delete take out from it this these
    them that one ones items item product products under below less than cheaper over above more
    expensive between and rupees rs inr price priced costing cost with
    buy buying purchase order want wanted wanna get looking budget range that which so
    show shows tell any some something good best nice new latest cheap affordable please
    there here thing things kind type sort lot also too just only really very much spend
    afford around about roughly approximately within range of my me us we our you your
    """.split()
)


@dataclass
class VoiceContext:
    path: str | None = None
    product_slug: str | None = None


@dataclass
class VoiceResult:
    transcript: str
    intent: str
    confidence: float
    speech: str
    action: dict = field(default_factory=lambda: {"type": "none"})
    cart_updated: bool = False
    # Search results, in the order they appear on the results page, so the
    # assistant can follow up with "number two" or "next".
    products: list[dict] = field(default_factory=list)


RESULTS_READ_AT_ONCE = 3


# ---------------- slot extraction ----------------

def _parse_amount(raw: str) -> Decimal | None:
    raw = raw.lower().replace(",", "").replace("₹", "").strip()
    multiplier = 1
    if raw.endswith("k"):
        raw, multiplier = raw[:-1], 1000
    elif raw.endswith(("thousand",)):
        raw, multiplier = raw.replace("thousand", "").strip(), 1000
    if raw in NUMBER_WORDS:
        return Decimal(NUMBER_WORDS[raw] * multiplier)
    if raw in TENS:
        return Decimal(TENS[raw] * multiplier)
    try:
        return Decimal(raw) * multiplier
    except Exception:
        return None


AMOUNT = r"(?:₹\s*)?(\d[\d,]*(?:\.\d+)?\s*(?:k|thousand)?|\w+\s+thousand)"


def extract_price(text: str) -> tuple[Decimal | None, Decimal | None, str]:
    t = text.lower()
    lo = hi = None
    m = re.search(rf"between\s+{AMOUNT}\s+(?:and|to)\s+{AMOUNT}", t)
    if m:
        lo, hi = _parse_amount(m.group(1)), _parse_amount(m.group(2))
        t = t.replace(m.group(0), " ")
    m = re.search(
        rf"(?:under|below|less than|cheaper than|within|up to|upto|max(?:imum)?|not more than|no more than|"
        rf"budget(?:\s+is|\s+of)?|(?:i\s+)?(?:can|could)\s+(?:only\s+)?(?:spend|afford)|"
        rf"around|about|roughly|approximately|in the range of|range of)\s+(?:rs\.?\s*|inr\s*|rupees\s*)?{AMOUNT}",
        t,
    )
    if m:
        hi = _parse_amount(m.group(1))
        t = t.replace(m.group(0), " ")
    m = re.search(rf"(?:over|above|more than|at least|min(?:imum)?)\s+{AMOUNT}", t)
    if m:
        lo = _parse_amount(m.group(1))
        t = t.replace(m.group(0), " ")
    if lo is None and hi is None:
        # "a laptop for 40000", "shoes at 2k": a plain amount is a budget, but only
        # when it's clearly money, not "for 2 people".
        m = re.search(rf"(?:for|at|of|costing)\s+(?:rs\.?\s*|inr\s*)?{AMOUNT}", t)
        amount = _parse_amount(m.group(1)) if m else None
        if amount is not None and amount >= 100:
            hi = amount
            t = t.replace(m.group(0), " ")
    return lo, hi, t


def extract_quantity(text: str) -> int:
    t = text.lower()
    m = re.search(r"\b(\d{1,2})\b", t)
    if m and 0 < int(m.group(1)) <= 20:
        return int(m.group(1))
    for word in re.findall(r"[a-z]+", t):
        if word in NUMBER_WORDS and word not in ("a", "an", "one"):
            return NUMBER_WORDS[word]
    return 1


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9][a-z0-9\-']*", text.lower())


def _singular(word: str) -> str:
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


def extract_search(db: Session, text: str) -> dict:
    """Pull category, attribute filters, price range and free-text query from a phrase."""
    lo, hi, rest = extract_price(text)
    words = _words(rest)

    categories = {c.slug: c for c in db.scalars(select(Category).where(Category.is_active.is_(True)))}
    name_to_slug = {c.name.lower(): slug for slug, c in categories.items()}
    category = None
    for w in words:
        slug = CATEGORY_SYNONYMS.get(w) or name_to_slug.get(w) or (w if w in categories else None)
        if slug in categories:
            category = slug
            if w in CATEGORY_SYNONYMS and w not in CATEGORY_ONLY_WORDS:
                continue  # "laptops" is also a useful search word
            words = [x for x in words if x != w]
            break

    values = db.execute(
        select(AttributeDefinition.slug, AttributeValue.slug, AttributeValue.value)
        .join(AttributeValue)
        .where(AttributeDefinition.is_filterable.is_(True), AttributeDefinition.data_type == "TEXT")
    ).all()
    attrs: list[str] = []
    for attr_slug, value_slug, value in values:
        # Only colours, brands and materials are matched from speech; sizes like "m" or "s"
        # collide with ordinary words.
        if attr_slug == "size":
            continue
        if value.lower() in words:
            attrs.append(f"{attr_slug}:{value_slug}")
            if attr_slug != "brand":  # brand names are also good search terms
                words = [x for x in words if x != value.lower()]

    query_words = list(dict.fromkeys(_singular(w) for w in words if w not in COMMAND_WORDS and not w.isdigit()))
    return {
        "q": " ".join(query_words) or None,
        "category": category,
        "attr": attrs,
        "min_price": lo,
        "max_price": hi,
    }


def _search_url(slots: dict) -> str:
    params: list[tuple[str, str]] = []
    if slots["q"]:
        params.append(("q", slots["q"]))
    if slots["category"]:
        params.append(("category", slots["category"]))
    if slots["min_price"] is not None:
        params.append(("min_price", str(int(slots["min_price"]))))
    if slots["max_price"] is not None:
        params.append(("max_price", str(int(slots["max_price"]))))
    params += [("attr", a) for a in slots["attr"]]
    if slots.get("semantic"):
        params.append(("semantic", "true"))
    return "/products" + (f"?{urlencode(params)}" if params else "")


def _describe_search(slots: dict, total: int) -> str:
    category = slots["category"].replace("-", " and ") if slots["category"] else None
    what = slots["q"] or "products"
    if category:
        what = f"{what} in {category}" if slots["q"] else category
    described = [a.split(":", 1)[1].replace("-", " ") for a in slots["attr"] if not a.startswith("brand:")]
    if described:
        what = f"{' '.join(described)} {what}"
    parts = [f"Found {total} {'result' if total == 1 else 'results'} for {what}"]
    if slots["max_price"] is not None:
        parts.append(f"under {format_price_spoken(slots['max_price'])}")
    if slots["min_price"] is not None:
        parts.append(f"over {format_price_spoken(slots['min_price'])}")
    return " ".join(parts) + "."


def _find_product(db: Session, text: str, context: VoiceContext):
    """The product a command refers to: the one on screen, or the best search match."""
    slots = extract_search(db, text)
    refers_to_screen = bool(re.search(r"\b(this|it|these|them|that|one more|another)\b", text.lower()))
    if context.product_slug and (refers_to_screen or not slots["q"]):
        return catalog.get_product(db, slug=context.product_slug)
    if slots["q"]:
        found = catalog.search_products(db, q=slots["q"], page_size=1)["items"]
        if found:
            return catalog.get_product(db, product_id=found[0].id)
        # Fall back to matching any single word, for transcripts with extra words.
        for word in slots["q"].split():
            found = catalog.search_products(db, q=word, page_size=1)["items"]
            if found:
                return catalog.get_product(db, product_id=found[0].id)
    return None


def _semantic_fallback(db: Session, text: str, slots: dict) -> dict | None:
    """When no product contains the words, look for products with a similar meaning.

    Loading the language model takes many seconds on a small machine, far too
    long for someone waiting on a spoken reply. So this only runs once the model
    is loaded; the first miss starts loading it in the background.
    """
    try:
        from app.ml.embeddings import embedder_ready, warm_embedder_in_background

        if not embedder_ready():
            warm_embedder_in_background()
            return None
        from app.services.semantic import semantic_search

        ranked = semantic_search(db, slots["q"] or text)
        if not ranked:
            return None
        page = catalog.search_products(
            db,
            product_ids=[pid for pid, _ in ranked],
            sort="relevance",
            category_slug=slots["category"],
            min_price=slots["min_price"],
            max_price=slots["max_price"],
            page_size=12,
        )
        if page["total"]:
            slots["semantic"] = True
        return page
    except Exception:
        return None


SIGN_IN = {"type": "navigate", "url": "/login"}


# ---------------- intent handlers ----------------

def process_command(db: Session, transcript: str, user: User | None, context: VoiceContext) -> VoiceResult:
    from app.ml.intent.predictor import get_predictor

    text = transcript.strip()
    if not text:
        return VoiceResult(transcript, "unknown", 0.0, "I didn't hear anything. Please try again.")

    prediction = get_predictor().predict(text)
    intent, confidence = prediction.intent, prediction.confidence
    result = VoiceResult(transcript=text, intent=intent, confidence=round(confidence, 3), speech="")

    if confidence < CONFIDENCE_THRESHOLD:
        result.intent = "unknown"
        result.speech = f"Sorry, I didn't understand “{text}”. {HELP_TEXT}"
        return result

    if intent == "help":
        result.speech = HELP_TEXT

    elif intent == "go_home":
        result.speech = "Going to the home page."
        result.action = {"type": "navigate", "url": "/"}

    elif intent == "search":
        slots = extract_search(db, text)
        try:
            page = catalog.search_products(
                db,
                q=slots["q"],
                category_slug=slots["category"],
                min_price=slots["min_price"],
                max_price=slots["max_price"],
                attributes=catalog.parse_attribute_filters(slots["attr"]),
                page_size=12,
            )
        except catalog.CatalogError:
            page = {"total": 0, "items": []}
        if page["total"] == 0 and slots["q"]:
            page = _semantic_fallback(db, text, slots) or page
        speech = _describe_search(slots, page["total"])
        items = page["items"]
        if items:
            shown = items[:RESULTS_READ_AT_ONCE]
            speech += " " + " ".join(
                f"{n}: {p.name}, {format_price_spoken(p.price)}." for n, p in enumerate(shown, 1)
            )
            more = " or say next for more" if len(items) > len(shown) else ""
            speech += f" Say a number to hear about one{more}."
        result.products = [
            {
                "slug": p.slug,
                "name": p.name,
                "price": str(p.price),
                "spoken_price": format_price_spoken(p.price),
                "in_stock": p.in_stock,
            }
            for p in items
        ]
        result.speech = speech
        result.action = {"type": "navigate", "url": _search_url(slots)}

    elif intent == "read_description":
        product = catalog.get_product(db, slug=context.product_slug) if context.product_slug else None
        if product is None or not product.is_published:
            result.speech = "Open a product first, then ask me to read its description."
        else:
            result.speech = catalog.to_detail(product).accessible_description

    elif intent in ("add_to_cart", "remove_from_cart", "view_cart", "checkout", "view_orders") and user is None:
        result.speech = "Please sign in first. Taking you to the sign in page."
        result.action = SIGN_IN

    elif intent == "add_to_cart":
        product = _find_product(db, text, context)
        if product is None:
            result.speech = "Which product? Open a product page or say its name, like add Lenovo laptop to my cart."
        else:
            qty = extract_quantity(text)
            try:
                cart = cart_service.to_cart_out(cart_service.add_item(db, user, product.id, qty))
                result.speech = (
                    f"Added {qty} {product.name} to your cart. "
                    f"You have {cart.item_count} {'item' if cart.item_count == 1 else 'items'}, "
                    f"totalling {format_price_spoken(cart.total)}."
                )
                result.cart_updated = True
            except cart_service.CartError as e:
                result.speech = f"I couldn't add {product.name}. {e}."

    elif intent == "remove_from_cart":
        cart = cart_service.get_or_create_cart(db, user)
        target = None
        if context.product_slug and re.search(r"\b(this|it|that)\b", text.lower()):
            target = next((i for i in cart.items if i.product.slug == context.product_slug), None)
        if target is None:
            words = {_singular(w) for w in _words(text)} - COMMAND_WORDS
            target = next(
                (i for i in cart.items if words & {_singular(w) for w in _words(i.product.name)}), None
            )
        if target is None:
            result.speech = "I couldn't find that item in your cart."
        else:
            name = target.product.name
            cart_out = cart_service.to_cart_out(cart_service.remove_item(db, user, target.product_id))
            result.speech = f"Removed {name}. Your cart total is now {format_price_spoken(cart_out.total)}."
            result.cart_updated = True

    elif intent == "view_cart":
        cart = cart_service.to_cart_out(cart_service.get_or_create_cart(db, user))
        if not cart.items:
            result.speech = "Your cart is empty."
        else:
            items = ", ".join(f"{i.quantity} {i.product.name}" for i in cart.items)
            result.speech = f"Your cart has {items}. The total is {format_price_spoken(cart.total)}."
        result.action = {"type": "navigate", "url": "/cart"}

    elif intent == "checkout":
        cart = cart_service.to_cart_out(cart_service.get_or_create_cart(db, user))
        if not cart.items:
            result.speech = "Your cart is empty, so there's nothing to check out yet."
        else:
            result.speech = f"Going to checkout. Your total is {format_price_spoken(cart.total)}."
            result.action = {"type": "navigate", "url": "/checkout"}

    elif intent == "view_orders":
        result.speech = "Opening your orders."
        result.action = {"type": "navigate", "url": "/orders"}

    return result
