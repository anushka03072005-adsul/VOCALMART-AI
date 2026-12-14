import math
import re
from collections import defaultdict
from decimal import Decimal

from sqlalchemy import Select, and_, case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.text import slugify
from app.models import (
    AttributeDefinition,
    AttributeValue,
    Category,
    CategoryAttributeDefinition,
    Product,
    ProductAttributeValue,
    ProductImage,
)
from app.schemas.catalog import (
    CategoryRef,
    Facet,
    FacetValue,
    ProductAttributeOut,
    ProductDetail,
    ProductImageOut,
    ProductListItem,
)
from app.services.accessibility import accessible_description

SORTS = {
    "newest": (Product.created_at.desc(), Product.id.desc()),
    "price_asc": (Product.price.asc(), Product.id),
    "price_desc": (Product.price.desc(), Product.id),
    "name": (Product.name.asc(), Product.id),
}


class CatalogError(ValueError):
    pass


# ---------- serialisation ----------

def _primary_image(product: Product) -> ProductImage | None:
    if not product.images:
        return None
    return next(
        (i for i in product.images if i.is_primary),
        min(product.images, key=lambda i: i.display_order),
    )


def to_list_item(product: Product) -> ProductListItem:
    image = _primary_image(product)
    return ProductListItem(
        id=product.id,
        name=product.name,
        slug=product.slug,
        price=product.price,
        mrp=product.mrp,
        rating=product.rating,
        rating_count=product.rating_count or 0,
        thumbnail_url=product.thumbnail_url,
        stock_quantity=product.stock_quantity,
        in_stock=product.stock_quantity > 0,
        category=CategoryRef.model_validate(product.category),
        primary_image=ProductImageOut.model_validate(image) if image else None,
    )


def to_detail(product: Product) -> ProductDetail:
    base = to_list_item(product)
    return ProductDetail(
        **base.model_dump(),
        description=product.description,
        is_active=product.is_active,
        is_published=product.is_published,
        created_at=product.created_at,
        images=[
            ProductImageOut.model_validate(i)
            for i in sorted(product.images, key=lambda i: (not i.is_primary, i.display_order))
        ],
        attributes=[
            ProductAttributeOut(
                attribute=pav.attribute_value.attribute_definition.name,
                attribute_slug=pav.attribute_value.attribute_definition.slug,
                value=pav.attribute_value.value,
                value_slug=pav.attribute_value.slug,
            )
            for pav in product.attribute_values
        ],
        accessible_description=accessible_description(product),
    )


PRODUCT_LOAD = (
    selectinload(Product.category),
    selectinload(Product.images),
    selectinload(Product.attribute_values)
    .selectinload(ProductAttributeValue.attribute_value)
    .selectinload(AttributeValue.attribute_definition),
)


# ---------- categories ----------

def category_and_descendant_ids(db: Session, category_id: int) -> list[int]:
    tree = (
        select(Category.id).where(Category.id == category_id).cte("tree", recursive=True)
    )
    tree = tree.union_all(select(Category.id).where(Category.parent_id == tree.c.id))
    return list(db.scalars(select(tree.c.id)))


def get_category_by_slug(db: Session, slug: str) -> Category | None:
    return db.scalar(select(Category).where(Category.slug == slug))


def category_attributes(db: Session, category: Category) -> list[CategoryAttributeDefinition]:
    return list(
        db.scalars(
            select(CategoryAttributeDefinition)
            .where(CategoryAttributeDefinition.category_id == category.id)
            .options(
                selectinload(CategoryAttributeDefinition.attribute_definition).selectinload(
                    AttributeDefinition.values
                )
            )
        )
    )


def unique_slug(db: Session, model, base: str, max_length: int, exclude_id: int | None = None) -> str:
    base = slugify(base, max_length - 6)
    slug, n = base, 2
    while True:
        q = select(model.id).where(model.slug == slug)
        if exclude_id is not None:
            q = q.where(model.id != exclude_id)
        if db.scalar(q) is None:
            return slug
        slug, n = f"{base}-{n}", n + 1


# ---------- product search ----------

def parse_attribute_filters(raw: list[str]) -> dict[str, set[str]]:
    """["color:black", "color:white", "size:m"] -> {"color": {"black", "white"}, "size": {"m"}}"""
    filters: dict[str, set[str]] = defaultdict(set)
    for item in raw:
        attr, sep, value = item.partition(":")
        if not sep or not attr.strip() or not value.strip():
            raise CatalogError(f"Invalid attribute filter '{item}', expected 'attribute:value'")
        for v in value.split(","):
            if v.strip():
                filters[attr.strip().lower()].add(v.strip().lower())
    return dict(filters)


# Search words that should also find products named differently.
SEARCH_ALIASES = {
    "phone": ["smartphone", "iphone", "mobile"],
    "mobile": ["phone", "smartphone"],
    "headphone": ["earphone", "earbud"],
    "earphone": ["earbud", "headphone"],
    "bag": ["backpack", "handbag"],
    "shoe": ["sneaker", "loafer", "boot"],
    "sneaker": ["shoe"],
    "tshirt": ["t-shirt", "tee"],
    "tee": ["t-shirt"],
    "watch": ["smartwatch"],
    "notebook": ["laptop"],
    "computer": ["laptop"],
}


def _terms(q: str) -> list[str]:
    seen: list[str] = []
    for t in q.lower().split():
        if t and t not in seen:
            seen.append(t)
    return seen


def _word_patterns(term: str) -> list[str]:
    """Postgres regexes matching words that start with the term or an alias.

    Matches start at a word boundary, so "phone" finds "phones" but not
    "headphones".
    """
    words = [term] + SEARCH_ALIASES.get(term.rstrip("s"), []) + SEARCH_ALIASES.get(term, [])
    # Longer words match as prefixes ("lapt" finds "laptops"); short ones must be
    # whole words, allowing plurals, so "pan" doesn't find "pants".
    return [
        r"\m" + re.escape(w) + ("" if len(w) >= 5 else r"(s|es)?\M")
        for w in dict.fromkeys(words)
    ]


def _name_matches_all(q: str):
    """1 when the product's name contains every search word, for ranking."""
    return and_(*[or_(*[Product.name.op("~*")(p) for p in _word_patterns(t)]) for t in _terms(q)])


def _base_query(
    db: Session,
    *,
    q: str | None,
    category_slug: str | None,
    min_price: Decimal | None,
    max_price: Decimal | None,
    in_stock: bool,
    attributes: dict[str, set[str]],
    include_unpublished: bool = False,
    product_ids: list[int] | None = None,
) -> Select:
    stmt = select(Product.id)
    if not include_unpublished:
        stmt = stmt.where(Product.is_active.is_(True), Product.is_published.is_(True))
    if product_ids is not None:
        stmt = stmt.where(Product.id.in_(product_ids))
    if q:
        for term in _terms(q):
            conditions = []
            for pattern in _word_patterns(term):
                conditions += [
                    Product.name.op("~*")(pattern),
                    Product.description.op("~*")(pattern),
                    Product.category.has(Category.name.op("~*")(pattern)),
                    Product.attribute_values.any(
                        ProductAttributeValue.attribute_value.has(AttributeValue.value.op("~*")(pattern))
                    ),
                ]
            stmt = stmt.where(or_(*conditions))
    if category_slug:
        category = get_category_by_slug(db, category_slug)
        if category is None:
            raise CatalogError(f"Unknown category '{category_slug}'")
        stmt = stmt.where(Product.category_id.in_(category_and_descendant_ids(db, category.id)))
    if min_price is not None:
        stmt = stmt.where(Product.price >= min_price)
    if max_price is not None:
        stmt = stmt.where(Product.price <= max_price)
    if in_stock:
        stmt = stmt.where(Product.stock_quantity > 0)
    # AND across attributes, OR within the values of one attribute.
    for attr_slug, value_slugs in attributes.items():
        stmt = stmt.where(
            Product.attribute_values.any(
                ProductAttributeValue.attribute_value.has(
                    (AttributeValue.slug.in_(value_slugs))
                    & AttributeValue.attribute_definition.has(AttributeDefinition.slug == attr_slug)
                )
            )
        )
    return stmt


def _facets(db: Session, id_query: Select) -> list[Facet]:
    rows = db.execute(
        select(
            AttributeDefinition.name,
            AttributeDefinition.slug,
            AttributeValue.value,
            AttributeValue.slug,
            func.count(func.distinct(ProductAttributeValue.product_id)),
        )
        .join(AttributeValue, AttributeValue.attribute_definition_id == AttributeDefinition.id)
        .join(ProductAttributeValue, ProductAttributeValue.attribute_value_id == AttributeValue.id)
        .where(
            AttributeDefinition.is_filterable.is_(True),
            ProductAttributeValue.product_id.in_(id_query.scalar_subquery()),
        )
        .group_by(
            AttributeDefinition.name, AttributeDefinition.slug, AttributeValue.value, AttributeValue.slug
        )
        .order_by(AttributeDefinition.name, AttributeValue.value)
    ).all()
    facets: dict[str, Facet] = {}
    for attr_name, attr_slug, value, value_slug, count in rows:
        facet = facets.setdefault(attr_slug, Facet(attribute=attr_name, slug=attr_slug, values=[]))
        facet.values.append(FacetValue(value=value, slug=value_slug, count=count))
    return list(facets.values())


def search_products(
    db: Session,
    *,
    q: str | None = None,
    category_slug: str | None = None,
    min_price: Decimal | None = None,
    max_price: Decimal | None = None,
    in_stock: bool = False,
    attributes: dict[str, set[str]] | None = None,
    sort: str = "newest",
    page: int = 1,
    page_size: int = 20,
    include_unpublished: bool = False,
    product_ids: list[int] | None = None,
    with_facets: bool = True,
) -> dict:
    relevance = sort == "relevance" and product_ids is not None
    if sort not in SORTS and not relevance:
        raise CatalogError(f"Unknown sort '{sort}'. Use one of: {', '.join(SORTS)}")
    id_query = _base_query(
        db,
        q=q,
        category_slug=category_slug,
        min_price=min_price,
        max_price=max_price,
        in_stock=in_stock,
        attributes=attributes or {},
        include_unpublished=include_unpublished,
        product_ids=product_ids,
    )
    total = db.scalar(select(func.count()).select_from(id_query.subquery())) or 0
    if relevance:
        # Keep the caller's ranking (e.g. semantic similarity), then paginate.
        matching = set(db.scalars(id_query))
        ranked = [pid for pid in product_ids if pid in matching]
        page_ids = ranked[(page - 1) * page_size : page * page_size]
        by_id = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_(page_ids)).options(*PRODUCT_LOAD))}
        products = [by_id[pid] for pid in page_ids]
    else:
        products = db.scalars(
            select(Product)
            .where(Product.id.in_(id_query.scalar_subquery()))
            .options(*PRODUCT_LOAD)
            .order_by(
                # A search lists products named after the words first ("laptop"
                # before a backpack whose description mentions laptops).
                *([case((_name_matches_all(q), 0), else_=1)] if q and _terms(q) else []),
                *SORTS[sort],
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    return {
        "items": [to_list_item(p) for p in products],
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": math.ceil(total / page_size) if total else 0,
        # Filter counts for the sidebar; voice search skips them.
        "facets": _facets(db, id_query) if with_facets else [],
    }


def get_product(db: Session, *, slug: str | None = None, product_id: int | None = None) -> Product | None:
    stmt = select(Product).options(*PRODUCT_LOAD)
    stmt = stmt.where(Product.slug == slug) if slug else stmt.where(Product.id == product_id)
    return db.scalar(stmt)


# ---------- admin writes ----------

def set_product_attributes(db: Session, product: Product, attributes: dict[str, str]) -> None:
    """Replace a product's attributes, validating them against its category."""
    category = db.get(Category, product.category_id)
    allowed = {ca.attribute_definition.slug: ca for ca in category_attributes(db, category)}
    new_values: list[AttributeValue] = []
    for attr_slug, value_slug in attributes.items():
        attr_slug, value_slug = attr_slug.lower(), value_slug.lower()
        if attr_slug not in allowed:
            raise CatalogError(
                f"Attribute '{attr_slug}' is not defined for category '{category.slug}'"
            )
        definition = allowed[attr_slug].attribute_definition
        value = next((v for v in definition.values if v.slug == value_slug), None)
        if value is None:
            raise CatalogError(f"'{value_slug}' is not a valid value for '{attr_slug}'")
        new_values.append(value)

    product.attribute_values.clear()
    db.flush()
    for value in new_values:
        product.attribute_values.append(ProductAttributeValue(attribute_value_id=value.id))
    db.flush()


def missing_required_attributes(db: Session, product: Product) -> list[str]:
    category = db.get(Category, product.category_id)
    required = {
        ca.attribute_definition.slug
        for ca in category_attributes(db, category)
        if ca.is_required
    }
    present = {
        db.get(AttributeValue, pav.attribute_value_id).attribute_definition.slug
        for pav in product.attribute_values
    }
    return sorted(required - present)


def ensure_publishable(db: Session, product: Product) -> None:
    if product.is_published:
        missing = missing_required_attributes(db, product)
        if missing:
            raise CatalogError(
                "Cannot publish: missing required attributes: " + ", ".join(missing)
            )
