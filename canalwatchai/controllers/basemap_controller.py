"""MVC Controller: 1:1 self-rendered Bangladesh vector basemap & viewport OSM waterway R-Tree API."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response

from .. import basemap, settings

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


_PLACE_LABELS_ETAG: str | None = None


def _map_file(name: str) -> FileResponse:
    path = settings.DATA_DIR / "reference" / "basemap" / name
    if not path.is_file():
        raise HTTPException(404, "Map file not built")
    return FileResponse(path, media_type="application/octet-stream", headers={"Cache-Control": "no-cache"})


@router.get("/api/v1/reference/basemap/bangladesh.pmtiles")
def bangladesh_street_map() -> FileResponse:
    """Street map background, one file (scripts/build_bd_basemap.py). The browser reads small parts of it by Range."""
    return _map_file("bangladesh.pmtiles")


@router.get("/api/v1/reference/basemap/rivers.pmtiles")
def bangladesh_rivers() -> FileResponse:
    """Rivers as satellites saw them last dry season (scripts/build_river_map.py), read the same way."""
    return _map_file("rivers.pmtiles")


@router.get("/api/v1/basemap/place-labels")
def basemap_place_labels(request: Request, response: Response) -> Any:
    """Serve compact multi-zoom bilingual place labels from the fixed local dataset.

    Browsers revalidate every time (ETag from the file), so a rebuilt label file shows up at once instead of after
    an hour-long cache; unchanged files cost a 304 with no body."""
    src = basemap.PLACE_LABELS_GZ_PATH if basemap.PLACE_LABELS_GZ_PATH.is_file() else basemap.PLACE_LABELS_PATH
    try:
        st = src.stat()
        etag = f'"pl-{int(st.st_mtime)}-{st.st_size}"'
    except OSError:
        etag = None
    global _PLACE_LABELS_ETAG
    if etag != _PLACE_LABELS_ETAG:  # file rebuilt since last request: drop the in-memory copies
        basemap.load_place_labels.cache_clear()
        basemap.load_place_labels_gzip_bytes.cache_clear()
        _PLACE_LABELS_ETAG = etag
    cache_headers = {"Cache-Control": "no-cache", "Vary": "Accept-Encoding"}
    if etag:
        cache_headers["ETag"] = etag
        if (request.headers.get("if-none-match") or "") == etag:
            return Response(status_code=304, headers=cache_headers)
    accept_encoding = (request.headers.get("accept-encoding") or "").lower()
    if "gzip" in accept_encoding:
        gz_bytes = basemap.load_place_labels_gzip_bytes()
        return Response(content=gz_bytes, media_type="application/json",
                        headers={"Content-Encoding": "gzip", **cache_headers})
    response.headers.update(cache_headers)
    return basemap.load_place_labels()
