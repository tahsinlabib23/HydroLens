"""MVC Controller: find a union, what the satellites warn of there, the files to take along, and results from the field."""
from __future__ import annotations

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field

from .. import area_words, areas, field_checks, field_pack, lite, rbac, settings
from ..anywhere_scan import validate_bangladesh_coord
from .feeds_controller import _base_url

router = APIRouter(tags=["areas"])
Lang = Literal["bn", "en"]
Kind = Literal["bank", "pond"]


def _area(area_id: str) -> dict[str, Any]:
    area = areas.get(area_id)
    if area is None:
        raise HTTPException(404, "unknown_area")
    return area


def site_url(area: dict[str, Any]) -> str:
    """The address to forward, only once the site has a public one."""
    return f"{settings.PUBLIC_BASE_URL.rstrip('/')}/lite?area={area['id']}" if settings.PUBLIC_BASE_URL.startswith("https://") else ""


def _spot(s: dict[str, Any]) -> dict[str, Any]:
    return {"code": s["code"], "kind": s["kind"], "lat": s["lat"], "lon": s["lon"], "directions": field_pack.directions(s),
            "site": s["site"], **{f"{k}_{lang}": v for lang in area_words.LANGS for k, v in (
                ("name", area_words.spot_name(s, lang)), ("why", area_words.spot_why(s, lang)),
                ("where", field_pack._union_name(s, lang)))}}


def page(area: dict[str, Any]) -> dict[str, Any]:
    f, score = areas.facts(area), field_checks.score(area)
    return {**f, "answer": {lang: area_words.answer(f, lang) for lang in area_words.LANGS},
            "message": {lang: area_words.message(f, lang, site_url(area)) for lang in area_words.LANGS},
            "checks": {lang: area_words.checks_line(score, lang) for lang in area_words.LANGS},
            "visits": {k: [_spot(s) for s in areas.to_visit(area, k, 10)] for k in areas.KINDS},
            "below": areas.below(area["id"]) if area["kind"] in ("district", "upazila") else []}


@router.get("/api/v1/areas/search")
def search_areas(q: str = Query(min_length=1, max_length=80)) -> list[dict[str, Any]]:
    return areas.search(q)


class Spot(BaseModel):
    lat: float
    lon: float


@router.post("/api/v1/areas/at")
def area_at(spot: Spot) -> dict[str, Any]:
    """The union around a phone's position. Sent in the body, so the position is not written to the server's log."""
    try:
        validate_bangladesh_coord(spot.lat, spot.lon)
    except ValueError as exc:
        raise HTTPException(422, "spot_outside") from exc
    union = areas.union_at(spot.lat, spot.lon)
    if union is None:
        raise HTTPException(503, "no_boundaries")
    return page(_area(union))


@router.get("/api/v1/areas/districts")
def districts_with_warnings() -> list[dict[str, Any]]:
    return areas.below()


@router.get("/api/v1/areas/{area_id}")
def area_page(area_id: str) -> dict[str, Any]:
    return page(_area(area_id))


def _file(data: bytes | None, media: str, name: str) -> Response:
    if data is None:
        raise HTTPException(404, "nothing_to_check")
    return Response(data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _name(area: dict[str, Any]) -> str:
    """Latin letters only, for a file name."""
    return "-".join("".join(c if c.isascii() and c.isalnum() else " " for c in area["name"]).lower().split()) or "area"


@router.get("/api/v1/areas/{area_id}/field-sheet.pdf")
def field_sheet(area_id: str, lang: Lang = "bn", kind: Kind | None = None, limit: int = Query(default=5, ge=1, le=10)) -> Response:
    area = _area(area_id)
    kind = kind or areas.first_kind(area)
    data = field_pack.sheet_pdf(area, kind, lang, limit) if kind else None
    return _file(data, "application/pdf", f"hydrolens-check-{_name(area)}-{kind}-{lang}.pdf")


@router.get("/api/v1/areas/{area_id}/monsoon-report.pdf")
def monsoon_report(area_id: str, season: Literal["before", "after"] = "before", lang: Lang = "bn") -> Response:
    area = _area(area_id)
    return _file(field_pack.season_report_pdf(area, season, lang), "application/pdf", f"hydrolens-{season}-monsoon-{_name(area)}-{lang}.pdf")


@router.get("/api/v1/areas/{area_id}/warnings.xlsx")
def warnings_excel(area_id: str, lang: Lang = "bn") -> Response:
    area = _area(area_id)
    return _file(field_pack.spots_xlsx(area, lang), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                 f"hydrolens-{_name(area)}-{lang}.xlsx")


# ---------------------------------------------------------------- results from the field

@router.get("/api/v1/field-checks/score")
def field_score() -> dict[str, Any]:
    """How often a visit found what the satellites warned of, for everyone to see."""
    score = field_checks.score()
    return {**score, "text": {lang: area_words.checks_line(score, lang) for lang in area_words.LANGS}}


class FieldCheck(BaseModel):
    code: str = Field(min_length=3, max_length=16)
    outcome: str = Field(max_length=24)
    checked_on: date
    note: str | None = Field(default=None, max_length=500)


@router.get("/api/v1/ops/field-checks")
def field_check_list(actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> list[dict[str, Any]]:
    return field_checks.newest()


@router.get("/api/v1/ops/field-checks/spot/{code}")
def field_check_spot(code: str, actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
    """The spot behind a code from the paper sheet, and what can be answered."""
    spot = areas.by_code(code)
    if spot is None:
        raise HTTPException(404, "unknown_spot")
    return {**_spot(spot), "outcomes": [{"id": k, "en": en, "bn": bn} for k, (_, en, bn) in field_checks.OUTCOMES[spot["kind"]].items()]}


@router.post("/api/v1/ops/field-checks", status_code=201)
def add_field_check(payload: FieldCheck, actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
    return field_checks.add(payload.code, payload.outcome, payload.checked_on, payload.note, actor)


# ---------------------------------------------------------------- light version

@router.get("/lite", response_class=HTMLResponse)
def lite_page(request: Request, lang: Lang = "bn", q: str = Query(default="", max_length=80),
              area: str = Query(default="", max_length=100)) -> HTMLResponse:
    """A small page without scripts or a map, for slow internet and old phones."""
    found = areas.get(area) if area else None
    html = lite.render(lang, q=q.strip(), area=page(found) if found else None, missing=bool(area) and found is None,
                       base=_base_url(request))
    return HTMLResponse(html, status_code=404 if area and found is None else 200, headers={"Cache-Control": "no-cache"})
