"""Management commands.

    python -m app.cli create-admin --email admin@example.com --name "Admin"
    python -m app.cli index-embeddings [--force]
"""

import argparse
import getpass
import sys

from app.db.database import SessionLocal
from app.models import UserRole
from app.services.auth import EmailAlreadyRegistered, get_user_by_email, register_user


def create_admin(email: str, name: str, password: str | None) -> None:
    password = password or getpass.getpass("Password (min 8 chars): ")
    if len(password) < 8:
        sys.exit("Password must be at least 8 characters.")
    db = SessionLocal()
    try:
        existing = get_user_by_email(db, email)
        if existing:
            existing.role = UserRole.ADMIN
            db.commit()
            print(f"Promoted existing user {existing.email} to ADMIN.")
            return
        try:
            user = register_user(db, email, password, name, role=UserRole.ADMIN)
        except EmailAlreadyRegistered:
            sys.exit("Email already registered.")
        print(f"Created admin {user.email}.")
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("create-admin")
    p.add_argument("--email", required=True)
    p.add_argument("--name", default="Administrator")
    p.add_argument("--password", help="Prompted for if omitted")
    p = sub.add_parser("index-embeddings", help="Build semantic search embeddings")
    p.add_argument("--force", action="store_true", help="Recompute even if unchanged")
    args = parser.parse_args()
    if args.command == "create-admin":
        create_admin(args.email, args.name, args.password)
    elif args.command == "index-embeddings":
        from app.services.semantic import index_all

        db = SessionLocal()
        try:
            print(f"Indexed {index_all(db, force=args.force)} product(s).")
        finally:
            db.close()


if __name__ == "__main__":
    main()
