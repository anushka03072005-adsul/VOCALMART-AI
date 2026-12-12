from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.api.deps import DB, AdminUser
from app.db.database import SessionLocal
from app.ml.errors import ImageError
from app.models import Category
from app.services import images

router = APIRouter(prefix="/admin/ai", tags=["admin-ai"])


class DescriptionRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    category_id: int
    # attribute name -> value, e.g. {"Color": "Black"}
    attributes: dict[str, str] = {}
    notes: str | None = Field(default=None, max_length=500)


class DescriptionResponse(BaseModel):
    description: str
    source: str


@router.post("/predict-attributes")
async def predict_attributes(
    _: AdminUser,
    db: DB,
    category_id: Annotated[int, Form()],
    file: Annotated[UploadFile, File()],
):
    """Suggest attribute values from a product photo. Suggestions need human review."""
    category = db.get(Category, category_id)
    if category is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    from app.services import product_ai  # loads OpenCV / CLIP only when used

    content = await file.read()
    try:
        images.validate_image(content, file.content_type)
        result = await run_in_threadpool(product_ai.predict_attributes, db, category, content)
    except (images.ImageStorageError, ImageError) as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return {
        "predictions": {k: vars(v) for k, v in result.predictions.items()},
        "dominant_colors": result.dominant_colors,
        "image": result.image,
        "warnings": result.warnings,
    }


@router.post("/generate-description", response_model=DescriptionResponse)
async def generate_description(payload: DescriptionRequest, _: AdminUser, db: DB):
    category = db.get(Category, payload.category_id)
    if category is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    from app.services import product_ai

    return await run_in_threadpool(
        product_ai.generate_description, payload.name, category.name, payload.attributes, payload.notes
    )


def _reindex(force: bool) -> None:
    from app.services.semantic import index_all

    db = SessionLocal()
    try:
        index_all(db, force=force)
    finally:
        db.close()


@router.post("/reindex", status_code=status.HTTP_202_ACCEPTED)
def reindex_embeddings(_: AdminUser, background: BackgroundTasks, force: bool = False):
    """Rebuild semantic search embeddings for all products."""
    from app.tasks import enqueue, reindex_embeddings

    if enqueue(reindex_embeddings, force):
        return {"status": "queued"}
    # No worker available: run it in this process after the response.
    background.add_task(_reindex, force)
    return {"status": "scheduled"}
