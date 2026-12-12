from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update

from app.api.deps import DB, CurrentUser, get_current_session
from app.core.security import hash_password, verify_password
from app.models import Address, Session
from app.schemas.address import AddressCreate, AddressOut, AddressUpdate
from app.schemas.auth import PasswordChange, UserOut, UserUpdate
from app.services.auth import revoke_all_sessions

router = APIRouter(prefix="/users/me", tags=["users"])


@router.patch("", response_model=UserOut)
def update_me(payload: UserUpdate, user: CurrentUser, db: DB):
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    db.commit()
    db.refresh(user)
    return user


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: PasswordChange,
    db: DB,
    session: Annotated[Session, Depends(get_current_session)],
):
    user = session.user
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    # Sign out every other device after a password change.
    revoke_all_sessions(db, user, except_session_id=session.id)


def _get_own_address(db: DB, user_id: int, address_id: int) -> Address:
    address = db.scalar(
        select(Address).where(Address.id == address_id, Address.user_id == user_id)
    )
    if address is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Address not found")
    return address


def _clear_default(db: DB, user_id: int) -> None:
    db.execute(update(Address).where(Address.user_id == user_id).values(is_default=False))


@router.get("/addresses", response_model=list[AddressOut])
def list_addresses(user: CurrentUser, db: DB):
    return db.scalars(
        select(Address)
        .where(Address.user_id == user.id)
        .order_by(Address.is_default.desc(), Address.created_at)
    ).all()


@router.post("/addresses", response_model=AddressOut, status_code=status.HTTP_201_CREATED)
def create_address(payload: AddressCreate, user: CurrentUser, db: DB):
    has_any = db.scalar(select(Address.id).where(Address.user_id == user.id).limit(1))
    data = payload.model_dump()
    if data["is_default"] or not has_any:
        _clear_default(db, user.id)
        data["is_default"] = True
    address = Address(user_id=user.id, **data)
    db.add(address)
    db.commit()
    db.refresh(address)
    return address


@router.patch("/addresses/{address_id}", response_model=AddressOut)
def update_address(address_id: int, payload: AddressUpdate, user: CurrentUser, db: DB):
    address = _get_own_address(db, user.id, address_id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("is_default"):
        _clear_default(db, user.id)
    for key, value in data.items():
        setattr(address, key, value)
    db.commit()
    db.refresh(address)
    return address


@router.delete("/addresses/{address_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_address(address_id: int, user: CurrentUser, db: DB):
    address = _get_own_address(db, user.id, address_id)
    was_default = address.is_default
    db.delete(address)
    db.flush()
    if was_default:
        replacement = db.scalar(
            select(Address).where(Address.user_id == user.id).order_by(Address.created_at)
        )
        if replacement:
            replacement.is_default = True
    db.commit()
