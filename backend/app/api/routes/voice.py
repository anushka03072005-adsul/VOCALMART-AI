from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.api.deps import DB, OptionalUser
from app.core.rate_limit import rate_limit
from app.services.voice import VoiceContext, process_command

router = APIRouter(
    prefix="/voice",
    tags=["voice"],
    dependencies=[Depends(rate_limit("voice", "voice_rate_limit"))],
)

MAX_UPLOAD = 5 * 1024 * 1024


class VoiceAction(BaseModel):
    type: str
    url: str | None = None


class VoiceProduct(BaseModel):
    slug: str
    name: str
    price: str
    spoken_price: str
    in_stock: bool


class VoiceResponse(BaseModel):
    transcript: str
    intent: str
    confidence: float
    speech: str
    action: VoiceAction
    cart_updated: bool
    products: list[VoiceProduct] = []


class TextCommand(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    path: str | None = None
    product_slug: str | None = None


def _respond(result) -> VoiceResponse:
    return VoiceResponse(
        transcript=result.transcript,
        intent=result.intent,
        confidence=result.confidence,
        speech=result.speech,
        action=VoiceAction(**result.action),
        cart_updated=result.cart_updated,
        products=[VoiceProduct(**p) for p in result.products],
    )


@router.post("/text", response_model=VoiceResponse)
def text_command(payload: TextCommand, user: OptionalUser, db: DB):
    """Run a typed command through the same pipeline as speech."""
    ctx = VoiceContext(path=payload.path, product_slug=payload.product_slug)
    return _respond(process_command(db, payload.text, user, ctx))


async def _transcribe(audio: UploadFile) -> str:
    from app.ml.asr import get_transcriber
    from app.ml.audio import AudioError, load_audio

    data = await audio.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Audio file is too large")
    try:
        samples = await run_in_threadpool(load_audio, data)
    except AudioError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return await run_in_threadpool(lambda: get_transcriber().transcribe(samples))


class Transcript(BaseModel):
    transcript: str


@router.post("/transcribe", response_model=Transcript)
async def transcribe(audio: Annotated[UploadFile, File(description="WAV audio, ideally 16 kHz mono")]):
    """Speech to text only. The browser assistant uses this when it has no built-in
    recognition, and decides what the words mean itself (it holds the conversation)."""
    return Transcript(transcript=await _transcribe(audio))


@router.post("/command", response_model=VoiceResponse)
async def voice_command(
    user: OptionalUser,
    db: DB,
    audio: Annotated[UploadFile, File(description="WAV audio, ideally 16 kHz mono")],
    path: Annotated[str | None, Form()] = None,
    product_slug: Annotated[str | None, Form()] = None,
):
    transcript = await _transcribe(audio)
    ctx = VoiceContext(path=path, product_slug=product_slug)
    return _respond(await run_in_threadpool(process_command, db, transcript, user, ctx))
