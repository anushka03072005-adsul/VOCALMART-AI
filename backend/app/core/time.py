from datetime import UTC, datetime


def utcnow() -> datetime:
    """Naive UTC timestamp, matching the naive DateTime columns in the schema."""
    return datetime.now(UTC).replace(tzinfo=None)
