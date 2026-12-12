"""Background jobs run by the Celery worker."""

import logging

from app.core.config import settings
from app.db.database import SessionLocal
from app.worker import celery_app

log = logging.getLogger(__name__)


@celery_app.task(name="app.tasks.index_product_embedding", autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def index_product_embedding(product_id: int) -> bool:
    from app.services.semantic import index_product

    with SessionLocal() as db:
        return index_product(db, product_id)


@celery_app.task(name="app.tasks.reindex_embeddings")
def reindex_embeddings(force: bool = False) -> int:
    from app.services.semantic import index_all

    with SessionLocal() as db:
        count = index_all(db, force=force)
    log.info("Re-indexed %d product embeddings", count)
    return count


@celery_app.task(name="app.tasks.cancel_stale_orders")
def cancel_stale_orders() -> int:
    from app.services.orders import cancel_stale_pending_orders

    with SessionLocal() as db:
        count = cancel_stale_pending_orders(db)
    if count:
        log.info("Cancelled %d unpaid orders older than %d minutes", count, settings.pending_order_ttl_minutes)
    return count


def enqueue(task, *args, **kwargs) -> bool:
    """Queue a task without ever breaking the request if Redis or the worker is down."""
    if not settings.enqueue_tasks:
        return False
    try:
        task.apply_async(args=args, kwargs=kwargs, retry=False)
        return True
    except Exception:
        log.warning("Could not queue %s; is Redis running?", task.name, exc_info=True)
        return False
