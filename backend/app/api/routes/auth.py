from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.api.deps import DB, CurrentUser, get_current_session
from app.core.config import settings
from app.core.rate_limit import rate_limit
from app.models import Session
from app.schemas.auth import AuthResponse, LoginRequest, RegisterRequest, UserOut
from app.services import auth as auth_service

router = APIRouter(prefix="/auth", tags=["auth"])
auth_limit = Depends(rate_limit("auth", "auth_rate_limit"))


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=settings.session_ttl_days * 24 * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[auth_limit],
)
def register(payload: RegisterRequest, response: Response, db: DB):
    try:
        user = auth_service.register_user(db, payload.email, payload.password, payload.full_name)
    except auth_service.EmailAlreadyRegistered:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    token, expires_at = auth_service.create_session(db, user)
    _set_session_cookie(response, token)
    return AuthResponse(user=UserOut.model_validate(user), access_token=token, expires_at=expires_at)


@router.post("/login", response_model=AuthResponse, dependencies=[auth_limit])
def login(payload: LoginRequest, response: Response, db: DB):
    user = auth_service.authenticate(db, payload.email, payload.password)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    token, expires_at = auth_service.create_session(db, user)
    _set_session_cookie(response, token)
    return AuthResponse(user=UserOut.model_validate(user), access_token=token, expires_at=expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    db: DB,
    session: Annotated[Session, Depends(get_current_session)],
):
    auth_service.revoke_session(db, session)
    response.delete_cookie(settings.session_cookie_name, path="/")


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser):
    return user
