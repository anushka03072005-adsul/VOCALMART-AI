import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings

log = logging.getLogger(__name__)


def _preload_models() -> None:
    from app.ml.asr import get_transcriber
    from app.ml.intent.predictor import get_predictor

    get_predictor()
    get_transcriber()
    log.info("Voice models loaded")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.preload_models:
        await run_in_threadpool(_preload_models)
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/health")
def health_check():
    return {"status": "ok"}
