"""MVC Controller: downloads for other programs, the feed of new warnings, and the public summary."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response

from .. import alerts, areas, open_data
from .feeds_controller import _base_url

router = APIRouter(tags=["open-data"])
District = Query(default=None, max_length=12, description="district id, as in /api/v1/open-data")


def _known(district: str | None) -> None:
    if district and (areas.get(district) or {}).get("kind") != "district":
        raise HTTPException(404, "unknown_area")


@router.get("/api/v1/open-data")
def open_data_overview(request: Request) -> dict[str, Any]:
    base = _base_url(request)
    return {**open_data.overview(), "ogc_url": f"{base}/api/v1/feeds/ogc", "wms_url": f"{base}/api/v1/feeds/wms",
            "rss_url": f"{base}/api/v1/feeds/alerts.rss", "json_feed_url": f"{base}/api/v1/feeds/alerts.json"}


@router.get("/api/v1/open-data/{kind}.{form}")
def open_data_file(kind: Literal["banks", "ponds", "places", "reports"], form: Literal["csv", "geojson"],
                   district: str | None = District, river: str | None = Query(default=None, max_length=40)) -> Response:
    _known(district)
    table = open_data.rows(kind, district, river)
    data, media = (open_data.as_csv(table), "text/csv; charset=utf-8") if form == "csv" else (open_data.as_geojson(table), "application/geo+json")
    return Response(data, media_type=media, headers={"Content-Disposition": f'attachment; filename="hydrolens-{kind}.{form}"'})


@router.get("/api/v1/feeds/alerts.{form}")
def alert_feed(request: Request, form: Literal["rss", "json"], lang: Literal["bn", "en"] = "bn", district: str | None = District) -> Response:
    _known(district)
    if form == "rss":
        return Response(alerts.rss(_base_url(request), lang, district), media_type="application/rss+xml; charset=utf-8")
    return JSONResponse(alerts.json_feed(_base_url(request), lang, district), media_type="application/feed+json")


@router.get("/api/v1/public-summary")
def public_summary() -> dict[str, Any]:
    return open_data.public_summary()
