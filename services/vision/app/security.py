"""HMAC request signing shared with the NestJS API."""

from __future__ import annotations

import hashlib
import hmac
import threading
import time


def sign(secret: str, timestamp: str, raw_body: bytes) -> str:
    message = timestamp.encode("utf-8") + b"." + raw_body
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


class ReplayGuard:
    """Remembers recently accepted signatures for the timestamp window."""

    def __init__(self, window_seconds: int = 300) -> None:
        self._window = window_seconds
        self._seen: dict[str, float] = {}
        self._lock = threading.Lock()

    def check_and_store(self, key: str, now: float | None = None) -> bool:
        current = now if now is not None else time.time()
        with self._lock:
            self._prune(current)
            if key in self._seen:
                return False
            self._seen[key] = current
            return True

    def _prune(self, now: float) -> None:
        cutoff = now - self._window
        expired = [key for key, seen_at in self._seen.items() if seen_at < cutoff]
        for key in expired:
            del self._seen[key]
