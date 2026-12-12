from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session as DBSession

from app.core.config import settings
from app.core.security import hash_token, utcnow
from app.db.session import get_db
from app.models import Session, User, UserRole

DB = Annotated[DBSession, Depends(get_db)]


def get_session_token(request: Request) -> str | None:
    auth = request.headers.get("Authorization")
    if auth and auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return request.cookies.get(settings.session_cookie_name)


def _active_session(db: DBSession, token: str | None) -> Session | None:
    if not token:
        return None
    session = db.scalar(select(Session).where(Session.token_hash == hash_token(token)))
    if (
        session is None
        or session.revoked_at is not None
        or session.expires_at <= utcnow()
        or not session.user.is_active
    ):
        return None
    return session


def get_optional_user(request: Request, db: DB) -> User | None:
    session = _active_session(db, get_session_token(request))
    return session.user if session else None


def get_current_session(request: Request, db: DB) -> Session:
    session = _active_session(db, get_session_token(request))
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return session


def get_current_user(
    session: Annotated[Session, Depends(get_current_session)],
) -> User:
    return session.user


def require_admin(user: Annotated[User, Depends(get_current_user)]) -> User:
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_optional_user)]
AdminUser = Annotated[User, Depends(require_admin)]
