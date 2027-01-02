"""Checks and headers for every request: size, requests sent from other websites, general speed limits, safety headers."""
from __future__ import annotations

import threading
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

from . import auth, database, limits, rbac, settings

MAX_JOBS = 4            # satellite checks running at once, for the whole site
SCANS_PER_HOUR = 10     # for one visitor
REPORTS_PER_HOUR = 20   # one phone network address can stand for many people
REPORTS_PER_DAY = 300   # for the whole site
API_PER_MINUTE = 600
HEAVY_PER_MINUTE = 60
_HEAVY = ("/api/v1/scenes", "/api/v1/exposure", "/api/v1/anywhere", "/api/v1/nisar/scenes", "/api/v1/feeds/wms",
          "/api/v1/reference/bank-shift", "/api/v1/open-data")
_HEAVY_ENDS = ("/ml-predict", "/report.pdf", "/review-bundle.zip", "/connectivity-scenario", "/exposure", "/dossier.pdf",
                "/field-sheet.pdf", "/monsoon-report.pdf", "/warnings.xlsx")
_PRIVATE = ("/api/v1/auth", "/api/v1/ops", "/api/v1/observations", "/api/v1/health/ops")
_CSP = ("default-src 'self'; script-src 'self'{inline}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        "font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; "
        "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")


def is_https(request: Request) -> bool:
    return request.url.scheme == "https" or settings.PUBLIC_BASE_URL.startswith("https://")


def set_login_cookie(request: Request, response: Response, token: str) -> None:
    response.set_cookie(auth.COOKIE, token, max_age=int(auth.LONGEST.total_seconds()), httponly=True, samesite="strict",
                        secure=is_https(request), path="/")


def from_another_site(request: Request) -> bool:
    """A browser says where a page's request comes from; programs without a browser send neither header."""
    origin = request.headers.get("origin")
    if origin is not None:
        return urlsplit(origin).netloc.lower() != request.headers.get("host", "").lower()
    return request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none")


def _refusal(request: Request) -> Response | None:
    path = request.url.path
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        size = request.headers.get("content-length")
        if "transfer-encoding" in request.headers or (size is not None and not size.isdigit()):
            return JSONResponse({"detail": "The request must state its size."}, 411)
        if size and int(size) > settings.MAX_GEOJSON_BYTES + 256_000:
            return JSONResponse({"detail": "Request body is too large."}, 413)
        if from_another_site(request):
            return JSONResponse({"detail": "This request came from another website."}, 403)
    if path.startswith("/api/") and not path.endswith(".pmtiles"):
        who = limits.client(request)
        heavy = path.startswith(_HEAVY) or path.endswith(_HEAVY_ENDS)
        if not limits.allow(f"api:{who}", API_PER_MINUTE, 60) or (heavy and not limits.allow(f"heavy:{who}", HEAVY_PER_MINUTE, 60)):
            return JSONResponse({"detail": "too_many"}, 429, headers={"Retry-After": "60"})
    return None


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def guard(request: Request, call_next):
        request.state.scan_slots = []
        try:
            response = _refusal(request) or await call_next(request)
        finally:  # by now the scan has its own job row, or was refused
            for slot in request.state.scan_slots:
                _starting.pop(slot, None)
        path, headers = request.url.path, response.headers
        # one local guide page has its script inside the page; everything else loads scripts from files
        headers["Content-Security-Policy"] = _CSP.format(inline=" 'unsafe-inline'" if path == "/guide/ivr-audio-review" else "")
        headers["X-Content-Type-Options"] = "nosniff"
        headers["X-Frame-Options"] = "DENY"
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        headers["Permissions-Policy"] = "geolocation=(self), microphone=(self), camera=(), payment=(), usb=()"
        if is_https(request):
            headers["Strict-Transport-Security"] = "max-age=31536000"
        if path.startswith(_PRIVATE):
            headers["Cache-Control"] = "no-store"
        return response

    # text and map data travel about 3 to 10 times smaller; the map file is read in parts and must stay as it is
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5,
                       exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, "application/octet-stream", "application/pdf"))


# ---------------------------------------------------------------- limits for single endpoints, used with Depends()

_starting: dict[object, bool] = {}  # scans still choosing pictures, which have no job row yet
_start_lock = threading.Lock()


def scan_limit(request: Request, actor: dict = Depends(rbac.resolve_actor)) -> None:
    """Satellite checks take minutes of computer time."""
    with _start_lock, database.engine.connect() as conn:
        running = conn.execute(select(func.count()).select_from(database.jobs).where(
            database.jobs.c.state.in_(["queued", "running"]),
            database.jobs.c.kind.in_(["analysis", "spectral_history", "feature_spectral_history"]))).scalar_one()
        if running + len(_starting) >= MAX_JOBS:
            raise HTTPException(429, "busy", headers={"Retry-After": "120"})
        slot = object()
        _starting[slot] = True
        request.state.scan_slots.append(slot)
    limits.take(request, "scan", SCANS_PER_HOUR * (6 if rbac.is_official(actor) else 1), 3600)


def report_limit(request: Request) -> None:
    limits.take(request, "report", REPORTS_PER_HOUR, 3600)
    if not limits.allow("reports", REPORTS_PER_DAY, 86400):
        raise HTTPException(429, "too_many")
