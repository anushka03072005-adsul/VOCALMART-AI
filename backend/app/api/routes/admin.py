from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select

from app.api.deps import DB, AdminUser
from app.models import (
    AttributeDefinition,
    AttributeValue,
    Category,
    CategoryAttributeDefinition,
    OrderStatus,
    Product,
    ProductImage,
)
from app.core.text import slugify
from app.schemas.catalog import (
    AttributeDefinitionCreate,
    AttributeDefinitionOut,
    AttributeValueCreate,
    AttributeValueOut,
    CategoryAttributeAssign,
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ProductCreate,
    ProductDetail,
    ProductImageCreate,
    ProductImageOut,
    ProductPage,
    ProductUpdate,
)
from app.schemas.order import OrderOut, OrderStatusUpdate
from app.services import catalog, images
from app.services import orders as order_service

router = APIRouter(prefix="/admin", tags=["admin"])


def _bad_request(e: Exception):
    return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))


def _get_or_404(db: DB, model, obj_id: int, label: str):
    obj = db.get(model, obj_id)
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{label} not found")
    return obj


# ---------------- categories ----------------

@router.get("/categories", response_model=list[CategoryOut])
def list_all_categories(_: AdminUser, db: DB):
    return db.scalars(select(Category).order_by(Category.name)).all()


@router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(payload: CategoryCreate, _: AdminUser, db: DB):
    if payload.parent_id is not None:
        _get_or_404(db, Category, payload.parent_id, "Parent category")
    category = Category(
        name=payload.name,
        slug=catalog.unique_slug(db, Category, payload.slug or payload.name, 120),
        description=payload.description,
        parent_id=payload.parent_id,
        is_active=payload.is_active,
    )
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, payload: CategoryUpdate, _: AdminUser, db: DB):
    category = _get_or_404(db, Category, category_id, "Category")
    data = payload.model_dump(exclude_unset=True)
    if data.get("parent_id") is not None:
        if data["parent_id"] in catalog.category_and_descendant_ids(db, category.id):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "A category cannot be its own ancestor")
        _get_or_404(db, Category, data["parent_id"], "Parent category")
    for key, value in data.items():
        setattr(category, key, value)
    db.commit()
    db.refresh(category)
    return category


@router.put("/categories/{category_id}/attributes", status_code=status.HTTP_204_NO_CONTENT)
def set_category_attributes(
    category_id: int, payload: list[CategoryAttributeAssign], _: AdminUser, db: DB
):
    category = _get_or_404(db, Category, category_id, "Category")
    definitions = {}
    for item in payload:
        definition = db.scalar(
            select(AttributeDefinition).where(AttributeDefinition.slug == item.attribute_slug)
        )
        if definition is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown attribute '{item.attribute_slug}'")
        definitions[definition.id] = item.is_required
    category.attribute_definitions.clear()
    db.flush()
    for definition_id, is_required in definitions.items():
        category.attribute_definitions.append(
            CategoryAttributeDefinition(attribute_definition_id=definition_id, is_required=is_required)
        )
    db.commit()


# ---------------- attributes ----------------

@router.get("/attributes", response_model=list[AttributeDefinitionOut])
def list_attributes(_: AdminUser, db: DB):
    return db.scalars(select(AttributeDefinition).order_by(AttributeDefinition.name)).all()


@router.post("/attributes", response_model=AttributeDefinitionOut, status_code=status.HTTP_201_CREATED)
def create_attribute(payload: AttributeDefinitionCreate, _: AdminUser, db: DB):
    definition = AttributeDefinition(
        name=payload.name,
        slug=catalog.unique_slug(db, AttributeDefinition, payload.slug or payload.name, 120),
        data_type=payload.data_type,
        description=payload.description,
        is_filterable=payload.is_filterable,
    )
    db.add(definition)
    db.commit()
    db.refresh(definition)
    return definition


@router.post(
    "/attributes/{attribute_id}/values",
    response_model=AttributeValueOut,
    status_code=status.HTTP_201_CREATED,
)
def create_attribute_value(attribute_id: int, payload: AttributeValueCreate, _: AdminUser, db: DB):
    definition = _get_or_404(db, AttributeDefinition, attribute_id, "Attribute")
    if definition.data_type.value == "NUMBER":
        try:
            float(payload.value)
        except ValueError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"'{definition.name}' values must be numbers")
    value_slug = slugify(payload.value)
    if any(v.slug == value_slug for v in definition.values):
        raise HTTPException(status.HTTP_409_CONFLICT, "This value already exists")
    value = AttributeValue(attribute_definition_id=definition.id, value=payload.value, slug=value_slug)
    db.add(value)
    db.commit()
    db.refresh(value)
    return value


# ---------------- products ----------------

@router.get("/products", response_model=ProductPage)
def list_all_products(
    _: AdminUser,
    db: DB,
    q: str | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
):
    return catalog.search_products(db, q=q, page=page, page_size=page_size, include_unpublished=True)


@router.post("/products", response_model=ProductDetail, status_code=status.HTTP_201_CREATED)
def create_product(payload: ProductCreate, _: AdminUser, db: DB):
    _get_or_404(db, Category, payload.category_id, "Category")
    product = Product(
        category_id=payload.category_id,
        name=payload.name,
        slug=catalog.unique_slug(db, Product, payload.slug or payload.name, 280),
        description=payload.description,
        price=payload.price,
        stock_quantity=payload.stock_quantity,
        is_active=payload.is_active,
        is_published=payload.is_published,
    )
    db.add(product)
    db.flush()
    try:
        catalog.set_product_attributes(db, product, payload.attributes)
        catalog.ensure_publishable(db, product)
    except catalog.CatalogError as e:
        db.rollback()
        raise _bad_request(e)
    db.commit()
    _enqueue_embedding(product.id)
    return catalog.to_detail(catalog.get_product(db, product_id=product.id))


@router.get("/products/{product_id}", response_model=ProductDetail)
def get_any_product(product_id: int, _: AdminUser, db: DB):
    product = catalog.get_product(db, product_id=product_id)
    if product is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Product not found")
    return catalog.to_detail(product)


@router.patch("/products/{product_id}", response_model=ProductDetail)
def update_product(product_id: int, payload: ProductUpdate, _: AdminUser, db: DB):
    product = _get_or_404(db, Product, product_id, "Product")
    data = payload.model_dump(exclude_unset=True)
    attributes = data.pop("attributes", None)
    if "category_id" in data:
        _get_or_404(db, Category, data["category_id"], "Category")
        if data["category_id"] != product.category_id and attributes is None:
            attributes = {}  # attributes belong to the old category
    for key, value in data.items():
        setattr(product, key, value)
    if "name" in data:
        product.slug = catalog.unique_slug(db, Product, data["name"], 280, exclude_id=product.id)
    db.flush()
    try:
        if attributes is not None:
            catalog.set_product_attributes(db, product, attributes)
        catalog.ensure_publishable(db, product)
    except catalog.CatalogError as e:
        db.rollback()
        raise _bad_request(e)
    db.commit()
    _enqueue_embedding(product.id)
    return catalog.to_detail(catalog.get_product(db, product_id=product.id))


@router.delete("/products/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(product_id: int, _: AdminUser, db: DB):
    """Soft delete: hides the product but keeps it for order history."""
    product = _get_or_404(db, Product, product_id, "Product")
    product.is_active = False
    product.is_published = False
    db.commit()


def _add_image(db: DB, product: Product, url: str, public_id: str | None, alt: str | None,
               is_primary: bool, display_order: int) -> ProductImage:
    if is_primary or not product.images:
        for img in product.images:
            img.is_primary = False
        is_primary = True
    image = ProductImage(
        product_id=product.id,
        image_url=url,
        public_id=public_id,
        alt_text=alt or product.name,
        is_primary=is_primary,
        display_order=display_order,
    )
    db.add(image)
    db.commit()
    db.refresh(image)
    return image


@router.post("/products/{product_id}/images", response_model=ProductImageOut, status_code=status.HTTP_201_CREATED)
def add_image_by_url(product_id: int, payload: ProductImageCreate, _: AdminUser, db: DB):
    product = _get_or_404(db, Product, product_id, "Product")
    return _add_image(db, product, str(payload.image_url), None, payload.alt_text,
                      payload.is_primary, payload.display_order)


@router.post(
    "/products/{product_id}/images/upload",
    response_model=ProductImageOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_image(
    product_id: int,
    _: AdminUser,
    db: DB,
    file: Annotated[UploadFile, File()],
    alt_text: Annotated[str | None, Form(max_length=500)] = None,
    is_primary: Annotated[bool, Form()] = False,
):
    product = _get_or_404(db, Product, product_id, "Product")
    content = await file.read()
    try:
        images.validate_image(content, file.content_type)
        url, public_id = await run_in_threadpool(images.upload_image, content)
    except images.ImageStorageNotConfigured as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    except images.ImageStorageError as e:
        raise _bad_request(e)
    return _add_image(db, product, url, public_id, alt_text, is_primary, len(product.images))


@router.delete("/products/{product_id}/images/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_image(product_id: int, image_id: int, _: AdminUser, db: DB):
    image = db.scalar(
        select(ProductImage).where(ProductImage.id == image_id, ProductImage.product_id == product_id)
    )
    if image is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image not found")
    public_id, was_primary = image.public_id, image.is_primary
    db.delete(image)
    db.flush()
    if was_primary:
        replacement = db.scalar(
            select(ProductImage)
            .where(ProductImage.product_id == product_id)
            .order_by(ProductImage.display_order)
        )
        if replacement:
            replacement.is_primary = True
    db.commit()
    if public_id:
        images.delete_image(public_id)


# ---------------- orders ----------------

@router.get("/orders", response_model=list[OrderOut])
def list_all_orders(_: AdminUser, db: DB, status_filter: Annotated[OrderStatus | None, Query(alias="status")] = None):
    return order_service.list_orders(db, status=status_filter)


@router.patch("/orders/{order_number}/status", response_model=OrderOut)
def update_order_status(order_number: str, payload: OrderStatusUpdate, _: AdminUser, db: DB):
    order = order_service.get_order(db, order_number)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    try:
        order_service.transition(db, order, payload.status)
    except order_service.OrderError as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e))
    return order_service.get_order(db, order_number)


def _enqueue_embedding(product_id: int) -> None:
    """Refresh the product's semantic search embedding on the Celery worker."""
    from app.tasks import enqueue, index_product_embedding

    enqueue(index_product_embedding, product_id)
