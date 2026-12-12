"""Fixed-window rate limiting, shared across workers through Redis."""

import logging
import threading
import time
from collections import defaultdict

from fastapi import HTTPException, Request, status

from app.core.config import settings

log = logging.getLogger(__name__)


class MemoryStore:
    def __init__(self):
        self._counts: dict[str, tuple[int, float]] = defaultdict(lambda: (0, 0.0))
        self._lock = threading.Lock()

    def hit(self, key: str, window: int) -> int:
        now = time.monotonic()
        with self._lock:
            count, reset = self._counts[key]
            if now >= reset:
                count, reset = 0, now + window
            count += 1
            self._counts[key] = (count, reset)
            return count

    def clear(self):
        with self._lock:
            self._counts.clear()


class RedisStore:
    def __init__(self, url: str):
        import redis

        self.client = redis.Redis.from_url(url, socket_connect_timeout=0.5, socket_timeout=0.5)

    def hit(self, key: str, window: int) -> int:
        pipe = self.client.pipeline()
        pipe.incr(key)
        pipe.expire(key, window, nx=True)
        return int(pipe.execute()[0])


memory_store = MemoryStore()
_store = None


def get_store():
    global _store
    if _store is None:
        try:
            store = RedisStore(settings.redis_url)
            store.client.ping()
            _store = store
        except Exception:
            log.warning("Redis unavailable; rate limits are per-process only")
            _store = memory_store
    return _store


def set_store(store) -> None:
    global _store
    _store = store


def client_ip(request: Request) -> str:
    # Behind a proxy (Render, Vercel) the original client is first in X-Forwarded-For.
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit(name: str, limit_setting: str, window: int = 60):
    """FastAPI dependency: allow `settings.<limit_setting>` requests per `window` seconds per IP."""

    def dependency(request: Request) -> None:
        if not settings.rate_limit_enabled:
            return
        limit = getattr(settings, limit_setting)
        key = f"ratelimit:{name}:{client_ip(request)}:{int(time.time() // window)}"
        try:
            count = get_store().hit(key, window)
        except Exception:
            log.warning("Rate limit store failed; allowing request", exc_info=True)
            return
        if count > limit:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Too many attempts. Please wait a minute and try again.",
                headers={"Retry-After": str(window)},
            )

    return dependency
