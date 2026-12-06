"""MVC Controller: Frontend pages, static assets, and guide downloads."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from fastapi.responses import FileResponse, HTMLResponse, Response

from .. import views

router = APIRouter(tags=["views"])


@router.get("/", response_class=HTMLResponse)
def home() -> FileResponse:
    dist_index = views.ROOT / "frontend" / "dist" / "index.html"
    if dist_index.is_file():
        # index.html points at content-hashed bundles; never let browsers keep a stale copy after an update
        return FileResponse(dist_index, media_type="text/html", headers={"Cache-Control": "no-cache"})
    return views.render_file_view("index.html")


@router.get("/legacy", response_class=HTMLResponse)
def legacy_home() -> FileResponse:
    return views.render_file_view("index.html")


@router.get("/forecast-skill", response_class=HTMLResponse)
def jamuna_forecast_skill() -> FileResponse:
    return views.render_file_view("canalwatchai/views/jamuna_skill/index.html", media_type="text/html")


@router.get("/forecast-skill/data.json")
def jamuna_forecast_skill_data() -> FileResponse:
    return views.render_file_view("canalwatchai/views/jamuna_skill/data.json", media_type="application/json")


@router.get("/forecast-skill/maps/{pilot}-{frame}.png")
def jamuna_flood_replay_map(
    pilot: Literal["sariakandi", "kazipur"], frame: Literal["0", "1", "2", "icimod"],
) -> FileResponse:
    return views.render_file_view(f"canalwatchai/views/jamuna_skill/{pilot}-{frame}.png", media_type="image/png")


@router.get("/assets/{asset_path:path}")
def frontend_asset(asset_path: str) -> FileResponse:
    assets_root = (views.ROOT / "frontend" / "dist" / "assets").resolve()
    target = (assets_root / asset_path).resolve()
    if assets_root not in target.parents or not target.is_file():
        return views.render_file_view("frontend/dist/assets/" + asset_path, not_found_detail="Frontend asset not found.")
    return FileResponse(target)


@router.get("/glofas-cell-review", response_class=HTMLResponse)
def glofas_cell_review_page() -> FileResponse:
    return views.render_file_view(
        "artifacts/glofas-cell-review-2026-11-06/review-map.html",
        media_type="text/html",
        not_found_detail="The local GloFAS cell-review page is not installed.",
    )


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
