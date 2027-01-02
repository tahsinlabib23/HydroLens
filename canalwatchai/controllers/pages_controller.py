"""MVC Controller: Frontend pages, static assets, and guide downloads."""
from __future__ import annotations

import logging
from typing import Literal
from urllib.parse import urlencode

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, Response

from .. import areas, link_preview, views
from .feeds_controller import _base_url

router = APIRouter(tags=["views"])


@router.get("/", response_class=HTMLResponse)
def home(request: Request) -> Response:
    dist_index = views.ROOT / "frontend" / "dist" / "index.html"
    if dist_index.is_file():
        # index.html points at content-hashed bundles; never let browsers keep a stale copy after an update
        place, area, tab, lang = (request.query_params.get(k, "") for k in ("place", "area", "tab", "lang"))
        tab = tab if tab in link_preview.SECTIONS else "area" if area else ""
        try:
            found = areas.get(area) if area and tab == "area" else areas.get(areas.PLACE + place) if place else None
            about = areas.facts(found) if found else None
        except Exception:  # the card is an extra: the page must open without it
            logging.getLogger(__name__).exception("No link preview for %r", request.url.query[:200])
            about = None
        kept = {"place": place if about and found["kind"] == "place" else "", "tab": tab,
                "area": area if about and found["kind"] != "place" else "", "lang": lang if lang in ("bn", "en") else ""}
        query = urlencode({k: v for k, v in kept.items() if v})
        title, text = link_preview.words(lang, about, tab)
        page = link_preview.into(dist_index.read_text(encoding="utf-8"), title, text, _base_url(request), f"/?{query}" if query else "/")
        return HTMLResponse(page, headers={"Cache-Control": "no-cache"})
    return views.render_file_view("index.html")


@router.get("/legacy", response_class=HTMLResponse)
def legacy_home() -> FileResponse:
    return views.render_file_view("index.html")


@router.get("/assets/{asset_path:path}")
def frontend_asset(asset_path: str) -> FileResponse:
    assets_root = (views.ROOT / "frontend" / "dist" / "assets").resolve()
    target = (assets_root / asset_path).resolve()
    if assets_root not in target.parents or not target.is_file():
        raise HTTPException(404, "Frontend asset not found.")
    # the build puts a new code in the name whenever a file changes, so a browser can keep its copy
    return FileResponse(target, headers={"Cache-Control": "public, max-age=31536000, immutable"})


@router.get("/guide/field-validation", response_class=Response)
def field_validation_guide() -> FileResponse:
    return views.render_file_view(
        "docs/guides/field-validation.md",
        media_type="text/markdown",
        filename="canalwatchai-field-validation.md",
    )


@router.get("/guide/field-measurements", response_class=Response)
def field_measurements_guide() -> FileResponse:
    return views.render_file_view(
        "docs/guides/field-measurements.md",
        media_type="text/markdown",
        filename="canalwatchai-field-measurements.md",
    )


@router.get("/guide/operator-runbook", response_class=Response)
def operator_runbook() -> FileResponse:
    return views.render_file_view(
        "docs/guides/operator-runbook.md",
        media_type="text/markdown",
        filename="canalwatchai-operator-runbook.md",
    )


@router.get("/guide/ivr-audio-review", response_class=HTMLResponse)
def ivr_audio_review_page() -> FileResponse:
    return views.render_file_view(
        "docs/guides/ivr-audio-review.html",
        media_type="text/html",
        not_found_detail="The local Bangla audio-review page is not installed.",
    )


@router.get("/styles.css")
def css() -> FileResponse:
    return views.render_file_view("styles.css", media_type="text/css")


@router.get("/bangladesh-map.js")
def bangladesh_map_js() -> FileResponse:
    return views.render_file_view("bangladesh-map.js", media_type="text/javascript")


@router.get("/app.js")
def javascript() -> FileResponse:
    return views.render_file_view("app.js", media_type="text/javascript")


@router.get("/sw.js")
def service_worker() -> FileResponse:
    response = views.render_file_view("frontend/dist/sw.js", media_type="text/javascript")
    response.headers["Cache-Control"] = "no-cache"
    return response


@router.get("/manifest.webmanifest")
def web_manifest() -> FileResponse:
    return views.render_file_view("frontend/dist/manifest.webmanifest", media_type="application/manifest+json")


@router.get("/icons/{name}.png")
def icon(name: Literal["icon-192", "icon-512", "maskable-192", "maskable-512", "apple-touch-icon", "share-card"]) -> FileResponse:
    return views.render_file_view(f"frontend/dist/icons/{name}.png", media_type="image/png")


@router.get("/favicon.svg")
def favicon_svg() -> Response:
    dist_icon = views.ROOT / "frontend" / "dist" / "favicon.svg"
    if dist_icon.is_file():
        return FileResponse(dist_icon, media_type="image/svg+xml")
    public_icon = views.ROOT / "frontend" / "public" / "favicon.svg"
    if public_icon.is_file():
        return FileResponse(public_icon, media_type="image/svg+xml")
    return views.empty_icon_response()


@router.get("/favicon.ico")
def favicon() -> Response:
    return views.empty_icon_response()
