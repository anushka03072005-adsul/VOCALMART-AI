import logging
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.deps import DB
from app.models import Category
from app.schemas.catalog import (
    AttributeDefinitionOut,
    CategoryAttributeOut,
    CategoryDetail,
    CategoryOut,
    ProductDetail,
    ProductPage,
)
from app.services import catalog

router = APIRouter(tags=["catalog"])


def _tree(categories: list[Category], parent_id: int | None = None) -> list[CategoryOut]:
    return [
        CategoryOut(
            id=c.id,
            name=c.name,
            slug=c.slug,
            description=c.description,
            parent_id=c.parent_id,
            is_active=c.is_active,
            children=_tree(categories, c.id),
        )
        for c in categories
        if c.parent_id == parent_id
    ]


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(db: DB):
    categories = db.scalars(
        select(Category).where(Category.is_active.is_(True)).order_by(Category.name)
    ).all()
    return _tree(list(categories))


@router.get("/categories/{slug}", response_model=CategoryDetail)
def get_category(slug: str, db: DB):
    category = db.scalar(
        select(Category)
        .where(Category.slug == slug, Category.is_active.is_(True))
        .options(selectinload(Category.children))
    )
    if category is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    return CategoryDetail(
        id=category.id,
        name=category.name,
        slug=category.slug,
        description=category.description,
        parent_id=category.parent_id,
        is_active=category.is_active,
        children=[CategoryOut.model_validate(c) for c in category.children if c.is_active],
        attributes=[
            CategoryAttributeOut(
                attribute=AttributeDefinitionOut.model_validate(ca.attribute_definition),
                is_required=ca.is_required,
            )
            for ca in catalog.category_attributes(db, category)
        ],
    )


@router.get("/products", response_model=ProductPage)
def list_products(
    db: DB,
    q: Annotated[str | None, Query(max_length=200, description="Search text")] = None,
    category: Annotated[str | None, Query(description="Category slug (includes subcategories)")] = None,
    min_price: Annotated[Decimal | None, Query(ge=0)] = None,
    max_price: Annotated[Decimal | None, Query(ge=0)] = None,
    in_stock: bool = False,
    attr: Annotated[
        list[str],
        Query(description="Attribute filter 'attribute:value', repeatable, e.g. attr=color:black"),
    ] = [],
    sort: Annotated[str, Query(pattern="^(newest|price_asc|price_desc|name|relevance)$")] = "newest",
    semantic: Annotated[
        bool, Query(description="Rank by meaning (vector search) instead of keyword matching")
    ] = False,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
):
    try:
        filters = dict(
            category_slug=category,
            min_price=min_price,
            max_price=max_price,
            in_stock=in_stock,
            attributes=catalog.parse_attribute_filters(attr),
            page=page,
            page_size=page_size,
        )
        if q and semantic:
            return _semantic(db, q, filters)
        result = catalog.search_products(db, q=q, sort=sort, **filters)
        if q and result["total"] == 0:
            # Nothing matched the words; try matching the meaning instead.
            fallback = _semantic(db, q, filters, quiet=True)
            if fallback and fallback["total"]:
                return fallback
        return result
    except catalog.CatalogError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))


def _semantic(db, q: str, filters: dict, quiet: bool = False) -> dict | None:
    from app.services.semantic import semantic_search

    try:
        ranked = semantic_search(db, q)
    except Exception:  # model unavailable: fall back to keywords rather than failing
        logging.getLogger(__name__).exception("Semantic search unavailable")
        if quiet:
            return None
        return catalog.search_products(db, q=q, **filters)
    return catalog.search_products(
        db, product_ids=[pid for pid, _ in ranked], sort="relevance", **filters
    )


@router.get("/products/{slug}", response_model=ProductDetail)
def get_product(slug: str, db: DB):
    product = catalog.get_product(db, slug=slug)
    if product is None or not product.is_active or not product.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Product not found")
    return catalog.to_detail(product)
