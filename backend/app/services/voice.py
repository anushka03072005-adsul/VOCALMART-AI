"""Turns a transcript into an action: intent classification + slot extraction."""

import re
from dataclasses import dataclass, field
from decimal import Decimal
from urllib.parse import urlencode

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings

from app.models import AttributeDefinition, AttributeValue, Category, User
from app.services import cart as cart_service
from app.services import catalog
from app.services.voice_i18n import count_word, lang_or_default, price, t

CONFIDENCE_THRESHOLD = 0.45

HELP_TEXT = t("help", "en")

NUMBER_WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "couple": 2, "pair": 2, "three": 3, "four": 4,
    "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
}
TENS = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60,
    "seventy": 70, "eighty": 80, "ninety": 90, "hundred": 100,
}
# Spoken words that name a category (singular forms; plurals are reduced first).
CATEGORY_SYNONYMS = {
    "electronic": "electronics", "electronics": "electronics", "gadget": "electronics",
    "laptop": "laptops", "notebook": "laptops", "computer": "laptops",
    "phone": "mobile-phones", "mobile": "mobile-phones", "smartphone": "mobile-phones", "cellphone": "mobile-phones",
    "tablet": "tablets",
    "clothes": "fashion", "clothing": "fashion", "apparel": "fashion", "fashion": "fashion",
    "shirt": "mens-shirts", "top": "womens-tops", "dress": "womens-dresses",
    "shoe": "shoes", "footwear": "shoes",
    "watch": "watches-jewellery", "jewellery": "jewellery", "jewelry": "jewellery",
    "sunglass": "sunglasses", "sunglasses": "sunglasses", "shade": "sunglasses",
    "bag": "bags", "handbag": "handbags", "purse": "handbags",
    "beauty": "beauty", "cosmetic": "beauty", "makeup": "makeup",
    "perfume": "fragrances", "fragrance": "fragrances", "scent": "fragrances", "skincare": "skin-care",
    "home": "home-kitchen", "kitchen": "kitchen", "cookware": "kitchen", "utensil": "kitchen",
    "furniture": "furniture", "decor": "home-decor", "decoration": "home-decor",
    "sport": "sports", "sports": "sports", "fitness": "sports", "gym": "sports",
    "grocery": "groceries", "groceries": "groceries", "food": "groceries", "vegetable": "groceries",
    "fruit": "groceries", "snack": "groceries",
}
# Category words that are also worth searching for: "watch" narrows the
# watches-and-jewellery department to watches.
CATEGORY_AND_SEARCH_WORDS = {"watch", "bag"}
# Words that carry the command rather than the thing being searched for.
COMMAND_WORDS = set(
    """
    search searching for find show me i want looking look up do you have browse open please can
    could you hey vocamart ok um need get list of some any in stock what see the a an to my is are
    i'm am would like add put buy cart basket bag into remove delete take out from it this these
    them that one ones items item product products under below less than cheaper over above more
    expensive between and rupees rs inr price priced costing cost with
    go open take section page category department aisle store shop shopping visit navigate
    display bring up at on all everything stuff collection range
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
    # Reply language: "en", "hi" or "mr". The command text itself arrives in English.
    lang: str = "en"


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
    elif raw.endswith(("lakh", "lakhs", "lac")):
        raw, multiplier = raw.rstrip("s").replace("lakh", "").replace("lac", "").strip(), 100000
    if raw in NUMBER_WORDS:
        return Decimal(NUMBER_WORDS[raw] * multiplier)
    if raw in TENS:
        return Decimal(TENS[raw] * multiplier)
    try:
        return Decimal(raw) * multiplier
    except Exception:
        return None


AMOUNT = r"(?:₹\s*)?(\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|lakhs?|lac)?|\w+\s+(?:thousand|lakhs?))"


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
    if len(word) > 4 and re.search(r"(ch|sh|x|ss|z)es$", word):
        return word[:-2]  # watches, dresses, boxes
    if len(word) > 3 and word.endswith("ies"):
        return word[:-3] + "y"  # accessories
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


def extract_search(db: Session, text: str) -> dict:
    """Pull category, attribute filters, price range and free-text query from a phrase."""
    lo, hi, rest = extract_price(text)
    words = _words(rest)

    categories = {c.slug: c for c in db.scalars(select(Category).where(Category.is_active.is_(True)))}
    name_to_slug = {c.name.lower(): slug for slug, c in categories.items()}
    category = None
    for w in words:
        one = _singular(w)
        slug = (
            CATEGORY_SYNONYMS.get(w) or CATEGORY_SYNONYMS.get(one) or name_to_slug.get(w)
            or (w if w in categories else None)
        )
        if slug in categories:
            category = slug
            if one not in CATEGORY_AND_SEARCH_WORDS:
                # Drop every word naming this category ("laptop ... laptops").
                words = [
                    x for x in words
                    if x != w and CATEGORY_SYNONYMS.get(x, CATEGORY_SYNONYMS.get(_singular(x))) != slug
                ]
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
        # Colours stay search words: most products describe their colour in the
        # name or description rather than as a filterable attribute.
        if attr_slug in ("size", "color"):
            continue
        if value.lower() in words:
            attrs.append(f"{attr_slug}:{value_slug}")
            if attr_slug != "brand":  # brand names are also good search terms
                words = [x for x in words if x != value.lower()]

    query_words = list(dict.fromkeys(_singular(w) for w in words if w not in COMMAND_WORDS and not w.isdigit()))
    return {
        "q": " ".join(query_words) or None,
        "category": category,
        "category_name": categories[category].name if category else None,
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


def _what(slots: dict, lang: str = "en") -> str:
    category = (slots.get("category_name") or slots["category"] or "").lower() or None
    what = slots["q"] or {"en": "products", "hi": "प्रोडक्ट", "mr": "प्रॉडक्ट"}[lang]
    if category and slots["q"]:
        what = {"en": f"{what} in {category}", "hi": f"{category} में {what}", "mr": f"{category} मधील {what}"}[lang]
    elif category:
        what = category
    described = [a.split(":", 1)[1].replace("-", " ") for a in slots["attr"] if not a.startswith("brand:")]
    if described:
        what = f"{' '.join(described)} {what}"
    return what


def _describe_search(slots: dict, total: int, lang: str = "en") -> str:
    parts = [t("found", lang, count=total, results=count_word(total, "result", lang), what=_what(slots, lang))]
    if slots["max_price"] is not None:
        parts.append(t("under", lang, price=price(slots["max_price"], lang)))
    if slots["min_price"] is not None:
        parts.append(t("over", lang, price=price(slots["min_price"], lang)))
    end = "." if lang != "hi" else "।"
    return " ".join(p for p in parts if p).replace("  ", " ") + end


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
    is loaded; with SEMANTIC_AUTOLOAD the first miss starts loading it in the
    background (or set PRELOAD_MODELS to load it at startup).
    """
    try:
        from app.ml.embeddings import embedder_ready, warm_embedder_in_background

        if not embedder_ready():
            if settings.semantic_autoload:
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

REFERS_TO_CURRENT = re.compile(
    r"\b(it|this|that|these|those|number|cart|basket|account|profile|orders?|description|details)\b"
)


def _looks_like_shopping_for(db: Session, text: str) -> bool:
    t = text.lower()
    if REFERS_TO_CURRENT.search(t):
        return False
    lo, hi, _ = extract_price(t)
    slots = extract_search(db, text)
    return bool(slots["q"] or slots["category"] or lo is not None or hi is not None)


_VOCAB: tuple[float, list[str]] = (0.0, [])


def search_vocabulary(db: Session) -> list[str]:
    """Words worth recognising: product names, brands and categories. Cached for 5 minutes."""
    import time

    from app.models import Product

    global _VOCAB
    if time.monotonic() - _VOCAB[0] < 300 and _VOCAB[1]:
        return _VOCAB[1]
    words: set[str] = set()
    names = db.scalars(select(Product.name).where(Product.is_published.is_(True), Product.is_active.is_(True)))
    cats = db.scalars(select(Category.name).where(Category.is_active.is_(True)))
    brands = db.scalars(select(AttributeValue.value).join(AttributeDefinition).where(AttributeDefinition.slug == "brand"))
    for text in [*names, *cats, *brands]:
        for w in _words(text):
            if len(w) >= 3 and not w.isdigit():
                words.add(_singular(w))
    _VOCAB = (time.monotonic(), sorted(words))
    return _VOCAB[1]


def correct_text(db: Session, text: str) -> tuple[str, list[tuple[str, str]]]:
    """Fix words the shopper probably didn't mean, using the catalog's own words.

    Joins words said apart ("lap top" -> "laptop") and replaces a word that
    matches nothing with the closest catalog word ("samsng" -> "samsung").
    Returns the fixed text and the (heard, fixed) changes.
    """
    import difflib

    vocab = search_vocabulary(db)
    targets = sorted(set(vocab) | set(CATEGORY_SYNONYMS))
    ok = set(targets) | COMMAND_WORDS | set(NUMBER_WORDS) | set(TENS)
    words = _words(text)
    out: list[str] = []
    changes: list[tuple[str, str]] = []
    i = 0
    while i < len(words):
        w = words[i]
        if i + 1 < len(words):
            pair = w + words[i + 1]
            if _singular(pair) in ok and (w not in ok or words[i + 1] not in ok or _singular(pair) in vocab):
                out.append(pair)
                changes.append((f"{w} {words[i + 1]}", pair))
                i += 2
                continue
        if len(w) >= 4 and not any(c.isdigit() for c in w) and w not in ok and _singular(w) not in ok:
            close = difflib.get_close_matches(_singular(w), targets, n=1, cutoff=0.75)
            if close:
                out.append(close[0])
                changes.append((w, close[0]))
                i += 1
                continue
        out.append(w)
        i += 1
    return " ".join(out), changes


def describe_product(product, lang: str = "en") -> str:
    """The spoken description of a product, in the shopper's language."""
    if lang_or_default(lang) == "en":
        return catalog.to_detail(product).accessible_description
    parts = [f"{product.name}.", t("desc_price", lang, price=price(product.price, lang))]
    if product.mrp and product.mrp > product.price:
        off = round((1 - product.price / product.mrp) * 100)
        if off >= 3:
            parts.append(t("desc_discount", lang, off=off, mrp=price(product.mrp, lang)))
    if product.rating:
        parts.append(t("desc_rating", lang, rating=f"{float(product.rating):.1f}"))
    if product.stock_quantity <= 0:
        parts.append(t("out_of_stock", lang))
    elif product.stock_quantity <= 5:
        parts.append(t("few_left", lang, n=product.stock_quantity))
    else:
        parts.append(t("in_stock", lang))
    if product.description:
        parts.append(product.description.strip())
    return " ".join(parts)


def process_command(db: Session, transcript: str, user: User | None, context: VoiceContext) -> VoiceResult:
    from app.ml.intent.predictor import get_predictor

    text = transcript.strip()
    if not text:
        return VoiceResult(transcript, "unknown", 0.0, "I didn't hear anything. Please try again.")

    prediction = get_predictor().predict(text)
    intent, confidence = prediction.intent, prediction.confidence
    result = VoiceResult(transcript=text, intent=intent, confidence=round(confidence, 3), speech="")
    lang = lang_or_default(context.lang)

    # "I want to buy a laptop under 50000" names something to look for, so it's a
    # search, not "add this to my cart". Adding needs a product to refer to:
    # "add it", "buy this one", "add number 2".
    if intent in ("add_to_cart", "read_description", "view_cart") and _looks_like_shopping_for(db, text):
        intent, confidence = "search", max(confidence, CONFIDENCE_THRESHOLD)
        result.intent, result.confidence = intent, round(confidence, 3)

    if confidence < CONFIDENCE_THRESHOLD:
        result.intent = "unknown"
        result.speech = t("not_understood", lang, help=t("help", lang))
        return result

    if intent == "help":
        result.speech = t("help", lang)

    elif intent == "go_home":
        result.speech = t("go_home", lang)
        result.action = {"type": "navigate", "url": "/"}

    elif intent == "search":
        slots = extract_search(db, text)
        correction = None
        if slots["q"]:
            # Misheard or misspelt words: "samsng", "perfum", "lap top".
            fixed_text, changes = correct_text(db, text)
            if changes:
                fixed_slots = extract_search(db, fixed_text)
                if fixed_slots["q"] != slots["q"] or fixed_slots["category"] != slots["category"]:
                    slots, correction = fixed_slots, changes
        try:
            page = catalog.search_products(
                db,
                q=slots["q"],
                category_slug=slots["category"],
                min_price=slots["min_price"],
                max_price=slots["max_price"],
                attributes=catalog.parse_attribute_filters(slots["attr"]),
                page_size=12,
                with_facets=False,
            )
        except catalog.CatalogError:
            page = {"total": 0, "items": []}
        if page["total"] == 0 and slots["q"]:
            page = _semantic_fallback(db, text, slots) or page
        speech = _describe_search(slots, page["total"], lang)
        # Say so when a word was swapped for another, not when "lap top" was joined.
        swapped = [(h, f) for h, f in (correction or []) if " " not in h]
        if swapped and page["total"]:
            heard = ", ".join(h for h, _ in swapped)
            fixed = ", ".join(f for _, f in swapped)
            speech = t("corrected", lang, heard=heard, fixed=fixed) + " " + speech

        items = page["items"]
        url = _search_url(slots)
        if not items and slots["max_price"] is not None:
            # Nothing in budget: say what the cheapest option costs instead of a dead end.
            try:
                cheapest = catalog.search_products(
                    db, q=slots["q"], category_slug=slots["category"],
                    attributes=catalog.parse_attribute_filters(slots["attr"]),
                    sort="price_asc", page_size=3, with_facets=False,
                )["items"]
            except catalog.CatalogError:
                cheapest = []
            if cheapest:
                items = cheapest
                # Show the same thing on screen: the cheapest first, no budget.
                url = _search_url({**slots, "max_price": None, "min_price": None})
                url += ("&" if "?" in url else "?") + "sort=price_asc"
                speech = t(
                    "none_in_budget", lang, what=_what(slots, lang), price=price(slots["max_price"], lang),
                    name=cheapest[0].name, cheapest=price(cheapest[0].price, lang),
                )
        if items:
            shown = items[:RESULTS_READ_AT_ONCE]
            speech += " " + " ".join(f"{n}: {p.name}, {price(p.price, lang)}." for n, p in enumerate(shown, 1))
            speech += " " + t("pick_number_more" if len(items) > len(shown) else "pick_number", lang)
        result.products = [
            {
                "slug": p.slug,
                "name": p.name,
                "price": str(p.price),
                "spoken_price": price(p.price, lang),
                "in_stock": p.in_stock,
            }
            for p in items
        ]
        result.speech = speech
        result.action = {"type": "navigate", "url": url}

    elif intent == "read_description":
        product = catalog.get_product(db, slug=context.product_slug) if context.product_slug else None
        if product is None or not product.is_published:
            result.speech = t("open_product_first", lang)
        else:
            result.speech = describe_product(product, lang)

    elif intent in ("add_to_cart", "remove_from_cart", "view_cart", "checkout", "view_orders") and user is None:
        result.speech = t("sign_in_first", lang)
        result.action = SIGN_IN

    elif intent == "add_to_cart":
        product = _find_product(db, text, context)
        if product is None:
            result.speech = t("which_product", lang)
        else:
            qty = extract_quantity(text)
            try:
                cart = cart_service.to_cart_out(cart_service.add_item(db, user, product.id, qty))
                result.speech = t(
                    "added", lang, qty=qty, name=product.name, count=cart.item_count,
                    items=count_word(cart.item_count, "item", lang), total=price(cart.total, lang),
                )
                result.cart_updated = True
            except cart_service.CartError as e:
                result.speech = t("add_failed", lang, name=product.name, error=e)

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
            result.speech = t("not_in_cart", lang)
        else:
            name = target.product.name
            cart_out = cart_service.to_cart_out(cart_service.remove_item(db, user, target.product_id))
            result.speech = t("removed", lang, name=name, total=price(cart_out.total, lang))
            result.cart_updated = True

    elif intent == "view_cart":
        cart = cart_service.to_cart_out(cart_service.get_or_create_cart(db, user))
        if not cart.items:
            result.speech = t("cart_empty", lang)
        else:
            items = ", ".join(f"{i.quantity} {i.product.name}" for i in cart.items)
            result.speech = t("cart_has", lang, items=items, total=price(cart.total, lang))
        result.action = {"type": "navigate", "url": "/cart"}

    elif intent == "checkout":
        cart = cart_service.to_cart_out(cart_service.get_or_create_cart(db, user))
        if not cart.items:
            result.speech = t("nothing_to_checkout", lang)
        else:
            result.speech = t("to_checkout", lang, total=price(cart.total, lang))
            result.action = {"type": "navigate", "url": "/checkout"}

    elif intent == "view_orders":
        result.speech = t("orders", lang)
        result.action = {"type": "navigate", "url": "/orders"}

    return result
