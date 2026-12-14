import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, status
from fastapi.responses import JSONResponse
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.api.router import api_router
from app.core.config import settings
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware
from app.db.database import engine

configure_logging()
log = logging.getLogger(__name__)

if settings.sentry_dsn:
    import sentry_sdk

    sentry_sdk.init(dsn=settings.sentry_dsn, environment=settings.environment, traces_sample_rate=0.1)


def _preload_models() -> None:
    from app.ml.asr import get_transcriber
    from app.ml.intent.predictor import get_predictor

    get_predictor()
    get_transcriber()
    log.info("Voice models loaded")


def _warm_up() -> None:
    """Do the slow first-time work before anyone is waiting on it: open a pooled
    database connection, run a catalog search, and load the intent model."""
    try:
        from app.db.database import SessionLocal
        from app.services import catalog

        with SessionLocal() as db:
            catalog.search_products(db, q="warm up", page_size=1)
    except Exception:
        log.warning("Database warm-up failed", exc_info=True)
    try:
        from app.ml.intent.predictor import get_predictor

        get_predictor()
    except Exception:
        log.warning("Couldn't preload the intent model; it will load on first use", exc_info=True)


def _expire_orders_forever(every_seconds: int = 300) -> None:
    """Cancel unpaid orders past their payment window (instead of a separate worker)."""
    import time

    from app.db.database import SessionLocal
    from app.services.orders import cancel_stale_pending_orders

    while True:
        time.sleep(every_seconds)
        try:
            with SessionLocal() as db:
                count = cancel_stale_pending_orders(db)
            if count:
                log.info("Cancelled %d unpaid orders past their payment window", count)
        except Exception:
            log.warning("Expiring unpaid orders failed; will retry", exc_info=True)


@asynccontextmanager
async def lifespan(_: FastAPI):
    problems = settings.production_problems()
    if settings.is_production and problems:
        raise RuntimeError("Unsafe production configuration: " + "; ".join(problems))
    for problem in problems if not settings.is_production else []:
        log.debug("Development setting: %s", problem)
    if settings.preload_models:
        await run_in_threadpool(_preload_models)
    else:
        # In the background, so start-up isn't delayed but the first visitor
        # doesn't pay for it either.
        threading.Thread(target=_warm_up, name="warm-up", daemon=True).start()
    if settings.expire_orders_in_app:
        threading.Thread(target=_expire_orders_forever, name="expire-orders", daemon=True).start()
    yield


app = FastAPI(
    title=settings.app_name,
    lifespan=lifespan,
    # Interactive API docs are handy locally but not needed publicly.
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None,
)

app.add_middleware(RequestContextMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)

app.include_router(api_router)

ML_PACKAGES = {"torch", "transformers", "librosa", "soundfile", "cv2", "numpy", "PIL"}


@app.exception_handler(OperationalError)
async def database_unavailable(request: Request, exc: OperationalError):
    """The database is restarting or unreachable: say so, instead of a bare 500."""
    log.warning("Database unavailable for %s %s: %s", request.method, request.url.path, exc.orig)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": "The store is restarting its database. Please try again in a few seconds."},
        headers={"Retry-After": "5"},
    )


@app.exception_handler(ModuleNotFoundError)
async def ml_not_installed(request: Request, exc: ModuleNotFoundError):
    """Slim deployments without the ML packages answer AI features with a clear 503."""
    if (exc.name or "").split(".")[0] in ML_PACKAGES:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Voice and AI features aren't installed on this server."},
        )
    raise exc


@app.get("/health", tags=["health"])
def health_check():
    """Liveness: the process is up."""
    return {"status": "ok"}


@app.get("/health/ready", tags=["health"])
def readiness_check(response: Response):
    """Readiness: dependencies are reachable."""
    checks: dict[str, str] = {}
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception:
        checks["database"] = "unavailable"
    try:
        import redis

        redis.Redis.from_url(settings.redis_url, socket_connect_timeout=0.5).ping()
        checks["redis"] = "ok"
    except Exception:
        checks["redis"] = "unavailable"
    # Redis only powers background jobs and shared rate limits, so it doesn't fail readiness.
    ready = checks["database"] == "ok"
    if not ready:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return {"status": "ok" if ready else "unavailable", "checks": checks}
