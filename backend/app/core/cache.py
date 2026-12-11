"""In-memory TTL cache and per-provider rate-limit tracker."""

import time
from typing import Any, Dict, Optional, Tuple


class TTLCache:
    def __init__(self, default_ttl: int = 300) -> None:
        self.default_ttl = default_ttl
        self._store: Dict[str, Tuple[float, Any]] = {}
        self._last_request_at: Dict[str, float] = {}

    def get(self, key: str) -> Optional[Any]:
        entry = self._store.get(key)
        if not entry:
            return None
        expires_at, val = entry
        if time.time() > expires_at:
            return None
        return val

    def get_stale(self, key: str) -> Optional[Any]:
        entry = self._store.get(key)
        return entry[1] if entry else None

    def set(self, key: str, value: Any, ttl: Optional[int] = None) -> None:
        ttl_sec = ttl if ttl is not None else self.default_ttl
        self._store[key] = (time.time() + ttl_sec, value)

    def can_call_provider(self, provider: str, min_interval_sec: float) -> bool:
        now = time.time()
        last = self._last_request_at.get(provider, 0.0)
        if now - last < min_interval_sec:
            return False
        self._last_request_at[provider] = now
        return True


provider_cache = TTLCache(default_ttl=300)
