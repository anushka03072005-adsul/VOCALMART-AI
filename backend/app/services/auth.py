from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session as DBSession

from app.core.config import settings
from app.core.security import (
    generate_session_token,
    hash_password,
    hash_token,
    utcnow,
    verify_password,
)
from app.models import Session, User, UserRole

# A real bcrypt hash used to keep login timing similar when the email is unknown.
_DUMMY_HASH = hash_password("timing-equaliser-password")


class EmailAlreadyRegistered(Exception):
    pass


def normalize_email(email: str) -> str:
    return email.strip().lower()


def get_user_by_email(db: DBSession, email: str) -> User | None:
    return db.scalar(select(User).where(func.lower(User.email) == normalize_email(email)))


def register_user(
    db: DBSession,
    email: str,
    password: str,
    full_name: str,
    role: UserRole = UserRole.CUSTOMER,
) -> User:
    if get_user_by_email(db, email):
        raise EmailAlreadyRegistered
    user = User(
        email=normalize_email(email),
        password_hash=hash_password(password),
        full_name=full_name.strip(),
        role=role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate(db: DBSession, email: str, password: str) -> User | None:
    user = get_user_by_email(db, email)
    if user is None:
        verify_password(password, _DUMMY_HASH)
        return None
    if not user.is_active or not verify_password(password, user.password_hash):
        return None
    return user


def create_session(db: DBSession, user: User) -> tuple[str, datetime]:
    token = generate_session_token()
    expires_at = utcnow() + timedelta(days=settings.session_ttl_days)
    db.add(Session(user_id=user.id, token_hash=hash_token(token), expires_at=expires_at))
    db.commit()
    return token, expires_at


def revoke_session(db: DBSession, session: Session) -> None:
    session.revoked_at = utcnow()
    db.commit()


def revoke_all_sessions(db: DBSession, user: User, except_session_id: int | None = None) -> None:
    now = utcnow()
    for s in user.sessions:
        if s.revoked_at is None and s.id != except_session_id:
            s.revoked_at = now
    db.commit()
