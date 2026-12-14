"""Plain-language product summaries written for screen readers and text-to-speech.

Prices are spelled with the currency word ("2,999 rupees") instead of a symbol,
because many screen readers announce "₹" inconsistently or not at all.
"""

from decimal import Decimal

from app.models import Product


def format_price_spoken(amount: Decimal | float | int, currency: str = "INR") -> str:
    amount = Decimal(amount)
    whole = int(amount)
    paise = int((amount - whole) * 100)
    unit = "rupees" if currency == "INR" else currency
    text = f"{whole:,} {unit}"
    if paise:
        text += f" and {paise} paise"
    return text


def stock_phrase(stock: int) -> str:
    if stock <= 0:
        return "Out of stock"
    if stock <= 5:
        return f"Only {stock} left in stock"
    return "In stock"


def product_attributes(product: Product) -> list[tuple[str, str]]:
    return [
        (pav.attribute_value.attribute_definition.name, pav.attribute_value.value)
        for pav in product.attribute_values
    ]


def accessible_description(product: Product) -> str:
    parts = [
        f"{product.name}.",
        f"Category: {product.category.name}.",
        f"Price: {format_price_spoken(product.price)}.",
    ]
    mrp = getattr(product, "mrp", None)
    if mrp and mrp > product.price:
        off = round((1 - product.price / mrp) * 100)
        if off >= 3:
            parts.append(f"That's {off} percent off the usual {format_price_spoken(mrp)}.")
    rating = getattr(product, "rating", None)
    if rating:
        count = getattr(product, "rating_count", 0) or 0
        from_count = f", from {count} rating{'s' if count != 1 else ''}" if count else ""
        parts.append(f"Rated {float(rating):.1f} out of 5{from_count}.")
    parts.append(f"{stock_phrase(product.stock_quantity)}.")
    attrs = product_attributes(product)
    if attrs:
        parts.append(" ".join(f"{name}: {value}." for name, value in attrs))
    if product.description:
        desc = product.description.strip()
        parts.append(desc if desc.endswith(".") else desc + ".")
    return " ".join(parts)
