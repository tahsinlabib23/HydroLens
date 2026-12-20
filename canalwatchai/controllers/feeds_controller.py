"""MVC Controller: GIS interoperability feeds (OGC API - Features, WMS 1.3.0)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response

from .. import gov_feeds, settings, wms

router = APIRouter(tags=["government-feeds"])


def _base_url(request: Request) -> str:
    if settings.PUBLIC_BASE_URL:
        return settings.PUBLIC_BASE_URL.rstrip("/")
    return str(request.base_url).rstrip("/")


def _parse_bbox(raw: str | None) -> tuple[float, float, float, float] | None:
    if not raw:
        return None
    parts = [p.strip() for p in raw.split(",")]
    if len(parts) != 4:
        raise HTTPException(400, "bbox must have 4 comma-separated numbers: west,south,east,north")
    try:
        w, s, e, n = [float(p) for p in parts]
    except ValueError as exc:
        raise HTTPException(400, "bbox coordinates must be numeric") from exc
    if e < w or n < s:
        raise HTTPException(400, "bbox must satisfy east >= west and north >= south")
    return w, s, e, n


@router.get("/api/v1/feeds/status")
def feeds_status(request: Request) -> dict[str, Any]:
    base = _base_url(request)
    counts = {
        cid: len(gov_feeds.load_ogc_collection_features(cid) or [])
        for cid in gov_feeds.OGC_COLLECTION_DEFS
    }
    return {
        "ogc_api_features": {
            "landing_url": f"{base}/api/v1/feeds/ogc",
            "collections_url": f"{base}/api/v1/feeds/ogc/collections",
            "collection_feature_counts": counts,
        },
        "wms_1_3_0": {
            "capabilities_url": f"{base}/api/v1/feeds/wms?SERVICE=WMS&REQUEST=GetCapabilities",
            "layers": list(gov_feeds.OGC_COLLECTION_DEFS),
            "crs": list(wms.SUPPORTED_CRS),
        },
    }


@router.get("/api/v1/feeds/ogc")
def ogc_landing_page(request: Request) -> dict[str, Any]:
    base = _base_url(request)
    return {
        "title": "HydroLens OGC API - Features",
        "description": "QGIS/ArcGIS-ready geospatial feeds for Bangladesh monitoring areas, riverbank risk, and pond loss.",
        "links": [
            {"href": f"{base}/api/v1/feeds/ogc", "rel": "self", "type": "application/json"},
            {"href": f"{base}/api/v1/feeds/ogc/conformance", "rel": "conformance", "type": "application/json"},
            {"href": f"{base}/api/v1/feeds/ogc/collections", "rel": "data", "type": "application/json"},
        ],
    }


@router.get("/api/v1/feeds/ogc/conformance")
def ogc_conformance() -> dict[str, Any]:
    return {"conformsTo": gov_feeds.OGC_CONFORMANCE_CLASSES}


@router.get("/api/v1/feeds/ogc/collections")
def ogc_collections(request: Request) -> dict[str, Any]:
    base = _base_url(request)
    return {
        "links": [{"href": f"{base}/api/v1/feeds/ogc/collections", "rel": "self", "type": "application/json"}],
        "collections": [
            gov_feeds.ogc_collection_metadata(cid, base_url=base)
            for cid in gov_feeds.OGC_COLLECTION_DEFS
        ],
    }


@router.get("/api/v1/feeds/ogc/collections/{collection_id}")
def ogc_collection_detail(collection_id: str, request: Request) -> dict[str, Any]:
    if collection_id not in gov_feeds.OGC_COLLECTION_DEFS:
        raise HTTPException(404, f"Unknown OGC collection: {collection_id}")
    return gov_feeds.ogc_collection_metadata(collection_id, base_url=_base_url(request))


@router.get("/api/v1/feeds/ogc/collections/{collection_id}/items")
def ogc_collection_items(
    collection_id: str,
    request: Request,
    bbox: str | None = Query(default=None, description="west,south,east,north filter in EPSG:4326"),
    limit: int = Query(default=500, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
) -> Response:
    parsed_bbox = _parse_bbox(bbox)
    result = gov_feeds.query_ogc_items(
        collection_id,
        bbox=parsed_bbox,
        limit=limit,
        offset=offset,
        base_url=_base_url(request),
    )
    if result is None:
        raise HTTPException(404, f"Unknown OGC collection: {collection_id}")
    import json

    return Response(content=json.dumps(result, separators=(",", ":")), media_type="application/geo+json")


@router.get("/api/v1/feeds/wms")
def wms_endpoint(request: Request) -> Response:
    """OGC WMS 1.3.0 (1.1.1 requests accepted): GetCapabilities, GetMap, GetFeatureInfo, GetLegendGraphic."""
    params = {k.lower(): v for k, v in request.query_params.items()}
    try:
        service = params.get("service", "WMS").upper()
        if service != "WMS":
            raise wms.WMSError("SERVICE must be WMS", "InvalidParameterValue")
        req = params.get("request", "").lower()
        if req in ("getcapabilities", "capabilities"):
            return Response(content=wms.capabilities_xml(_base_url(request)), media_type="text/xml; charset=utf-8")
        if req == "getmap":
            return Response(content=wms.get_map(params), media_type="image/png",
                            headers={"Cache-Control": "public, max-age=300"})
        if req == "getfeatureinfo":
            body, media = wms.get_feature_info(params)
            return Response(content=body, media_type=media)
        if req == "getlegendgraphic":
            return Response(content=wms.get_legend(params), media_type="image/png")
        raise wms.WMSError("REQUEST must be GetCapabilities, GetMap, GetFeatureInfo or GetLegendGraphic",
                           "OperationNotSupported")
    except wms.WMSError as err:
        return Response(content=wms.exception_xml(err), status_code=err.status, media_type="text/xml; charset=utf-8")
