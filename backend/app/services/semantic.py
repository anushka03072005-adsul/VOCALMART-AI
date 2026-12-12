"""Semantic product search backed by pgvector."""

import hashlib
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ml.embeddings import get_embedder
from app.models import Product, ProductEmbedding
from app.services.catalog import get_product

log = logging.getLogger(__name__)

# Cosine distance (0 = identical, 2 = opposite). Matches further away are ignored.
MAX_DISTANCE = 0.75


def product_text(product: Product) -> str:
    attrs = ", ".join(
        f"{pav.attribute_value.attribute_definition.name} {pav.attribute_value.value}"
        for pav in product.attribute_values
    )
    parts = [product.name, f"Category: {product.category.name}"]
    if attrs:
        parts.append(attrs)
    if product.description:
        parts.append(product.description)
    return ". ".join(parts)


def index_product(db: Session, product_id: int, force: bool = False) -> bool:
    """Create or refresh one product's embedding. Returns True if it was (re)computed."""
    product = get_product(db, product_id=product_id)
    if product is None:
        return False
    text = product_text(product)
    digest = hashlib.sha256(text.encode()).hexdigest()
    embedder = get_embedder()
    row = db.get(ProductEmbedding, product_id)
    if row and row.content_hash == digest and row.model == embedder.model_name and not force:
        return False
    vector = embedder.embed([text])[0]
    if row is None:
        db.add(ProductEmbedding(product_id=product_id, embedding=vector, content_hash=digest, model=embedder.model_name))
    else:
        row.embedding, row.content_hash, row.model = vector, digest, embedder.model_name
    db.commit()
    return True


def index_all(db: Session, force: bool = False) -> int:
    ids = db.scalars(select(Product.id).order_by(Product.id)).all()
    return sum(index_product(db, pid, force=force) for pid in ids)


def semantic_search(db: Session, query: str, limit: int = 50, max_distance: float = MAX_DISTANCE) -> list[tuple[int, float]]:
    """Return (product_id, cosine distance) pairs, closest first."""
    vector = get_embedder().embed([query])[0]
    distance = ProductEmbedding.embedding.cosine_distance(vector).label("distance")
    rows = db.execute(
        select(ProductEmbedding.product_id, distance)
        .join(Product, Product.id == ProductEmbedding.product_id)
        .where(Product.is_active.is_(True), Product.is_published.is_(True))
        .order_by(distance)
        .limit(limit)
    ).all()
    return [(pid, float(d)) for pid, d in rows if d <= max_distance]
