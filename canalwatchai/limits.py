"""How often one visitor may do something. Counts are kept in memory: they restart with the app, and each app process
has its own, so run one process (the default) or move them to the database first."""
from __future__ import annotations

import threading
import time
from collections import deque

from fastapi import HTTPException, Request

_lock = threading.Lock()
_hits: dict[str, deque[float]] = {}
_longest = 0.0
_next_clean = 0.0


def client(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _live(key: str, seconds: float, now: float) -> deque[float]:
    hits = _hits.setdefault(key, deque())
    while hits and now - hits[0] > seconds:
        hits.popleft()
    return hits


def _add(hits: deque[float], seconds: float, now: float) -> None:
    global _longest, _next_clean
    hits.append(now)
    _longest = max(_longest, seconds)
    if now > _next_clean:  # forget visitors who have gone
        _next_clean = now + 60
        for old in [k for k, h in _hits.items() if not h or now - h[-1] > _longest]:
            del _hits[old]


def full(key: str, most: int, seconds: float) -> bool:
    with _lock:
        return len(_live(key, seconds, time.monotonic())) >= most


def count(key: str, seconds: float) -> None:
    now = time.monotonic()
    with _lock:
        _add(_live(key, seconds, now), seconds, now)


def uncount(key: str) -> None:
    """Take back the latest use."""
    with _lock:
        if _hits.get(key):
            _hits[key].pop()


def allow(key: str, most: int, seconds: float) -> bool:
    """Count one use, unless the limit is reached."""
    now = time.monotonic()
    with _lock:
        hits = _live(key, seconds, now)
        if len(hits) >= most:
            return False
        _add(hits, seconds, now)
    return True


def take(request: Request, what: str, most: int, seconds: float) -> None:
    if not allow(f"{what}:{client(request)}", most, seconds):
        raise HTTPException(429, "too_many", headers={"Retry-After": str(int(min(seconds, 3600)))})


def reset() -> None:
    with _lock:
        _hits.clear()
