"""Celery application.

    celery -A app.worker worker --loglevel=info          (add --pool=solo on Windows)
    celery -A app.worker beat --loglevel=info            (periodic jobs)
"""

from celery import Celery

from app.core.config import settings
from app.core.logging import configure_logging

configure_logging()

celery_app = Celery("vocamart", broker=settings.redis_url, backend=settings.redis_url, include=["app.tasks"])
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_expires=3600,
    task_acks_late=True,  # re-run a task if the worker dies mid-way
    worker_prefetch_multiplier=1,  # ML tasks are slow; don't hoard them
    broker_connection_retry_on_startup=True,
    timezone="UTC",
    beat_schedule={
        "cancel-stale-orders": {"task": "app.tasks.cancel_stale_orders", "schedule": 300.0},
        "refresh-embeddings": {"task": "app.tasks.reindex_embeddings", "schedule": 6 * 3600.0},
    },
)
