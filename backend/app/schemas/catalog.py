from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models.attribute_definition import AttributeDataType


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ----- categories & attributes -----

class AttributeValueOut(ORM):
    id: int
    value: str
    slug: str


class AttributeDefinitionOut(ORM):
    id: int
    name: str
    slug: str
    data_type: AttributeDataType
    description: str | None
    is_filterable: bool
    values: list[AttributeValueOut] = []


class CategoryAttributeOut(BaseModel):
    attribute: AttributeDefinitionOut
    is_required: bool


class CategoryRef(ORM):
    id: int
    name: str
    slug: str


class CategoryOut(ORM):
    id: int
    name: str
    slug: str
    description: str | None
    parent_id: int | None
    is_active: bool
    children: list["CategoryOut"] = []


class CategoryDetail(CategoryOut):
    attributes: list[CategoryAttributeOut] = []


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    slug: str | None = Field(default=None, max_length=120)
    description: str | None = None
    parent_id: int | None = None
    is_active: bool = True


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = None
    parent_id: int | None = None
    is_active: bool | None = None


class CategoryAttributeAssign(BaseModel):
    attribute_slug: str
    is_required: bool = False


class AttributeDefinitionCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    slug: str | None = Field(default=None, max_length=120)
    data_type: AttributeDataType = AttributeDataType.TEXT
    description: str | None = None
    is_filterable: bool = True


class AttributeValueCreate(BaseModel):
    value: str = Field(min_length=1, max_length=100)


# ----- products -----

class ProductImageOut(ORM):
    id: int
    image_url: str
    alt_text: str | None
    display_order: int
    is_primary: bool


class ProductAttributeOut(BaseModel):
    attribute: str
    attribute_slug: str
    value: str
    value_slug: str


class ProductListItem(BaseModel):
    id: int
    name: str
    slug: str
    price: Decimal
    mrp: Decimal | None = None
    rating: Decimal | None = None
    rating_count: int = 0
    thumbnail_url: str | None = None
    stock_quantity: int
    in_stock: bool
    category: CategoryRef
    primary_image: ProductImageOut | None


class ProductDetail(ProductListItem):
    description: str | None
    is_active: bool
    is_published: bool
    created_at: datetime
    images: list[ProductImageOut]
    attributes: list[ProductAttributeOut]
    accessible_description: str


class FacetValue(BaseModel):
    value: str
    slug: str
    count: int


class Facet(BaseModel):
    attribute: str
    slug: str
    values: list[FacetValue]


class ProductPage(BaseModel):
    items: list[ProductListItem]
    total: int
    page: int
    page_size: int
    pages: int
    facets: list[Facet]


class ProductCreate(BaseModel):
    category_id: int
    name: str = Field(min_length=1, max_length=255)
    slug: str | None = Field(default=None, max_length=280)
    description: str | None = None
    price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    stock_quantity: int = Field(default=0, ge=0)
    is_active: bool = True
    is_published: bool = False
    # attribute slug -> value slug, e.g. {"color": "black", "size": "m"}
    attributes: dict[str, str] = {}


class ProductUpdate(BaseModel):
    category_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    price: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    stock_quantity: int | None = Field(default=None, ge=0)
    is_active: bool | None = None
    is_published: bool | None = None
    attributes: dict[str, str] | None = None


class ProductImageCreate(BaseModel):
    image_url: HttpUrl
    alt_text: str | None = Field(default=None, max_length=500)
    is_primary: bool = False
    display_order: int = 0
