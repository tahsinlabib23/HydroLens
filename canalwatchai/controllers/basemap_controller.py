"""MVC Controller: 1:1 self-rendered Bangladesh vector basemap & viewport OSM waterway R-Tree API."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from .. import basemap

router = APIRouter(tags=["basemap"])


@router.get("/api/v1/reference/bangladesh-basemap")
def bangladesh_basemap_reference(request: Request, response: Response) -> Any:
    accept_encoding = (request.headers.get("accept-encoding") or "").lower()
    if "gzip" in accept_encoding:
        gz_bytes = basemap.load_basemap_gzip_bytes()
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={
                "Content-Encoding": "gzip",
                "Cache-Control": "no-cache",
                "Vary": "Accept-Encoding",
            },
        )
    response.headers["Cache-Control"] = "no-cache"
    return basemap.load_basemap()


@router.get("/api/v1/reference/bangladesh-waterways/bbox")
def bangladesh_waterways_bbox(
    west: float = Query(..., ge=87.5, le=93.5),
    south: float = Query(..., ge=20.0, le=27.0),
    east: float = Query(..., ge=87.5, le=93.5),
    north: float = Query(..., ge=20.0, le=27.0),
    zoom: float = Query(default=12.0, ge=6.0, le=19.0),
    limit: int = Query(default=4500, ge=100, le=8000),
) -> dict[str, Any]:
    if east <= west or north <= south:
        return {"type": "FeatureCollection", "features": [], "count": 0, "truncated": False}
    return basemap.query_waterways_bbox(west, south, east, north, zoom=zoom, limit=limit)
