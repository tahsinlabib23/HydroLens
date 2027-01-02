"""GIS interoperability feeds: OGC API - Features collections (also drawn by the WMS in wms.py)."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import database, real_erosion, settings


OGC_CONFORMANCE_CLASSES = [
    "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core",
    "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/oas30",
    "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson",
]

OGC_COLLECTION_DEFS: dict[str, dict[str, Any]] = {
    "monitoring-regions": {
        "title": "HydroLens Monitoring Regions",
        "description": "Approximate river, haor, wetland, and urban canal pilot areas monitored by HydroLens.",
    },
    "bank-risk": {
        "title": "Riverbank Erosion Risk Strips (Bank-Risk v3)",
        "description": "250 m bank segments with calibrated probability of >50 m erosion by next post-monsoon.",
    },
    "pond-loss": {
        "title": "Pond & Wetland Water-Loss Candidates",
        "description": (
            "Satellite-flagged ponds and wetlands (0.3–100 ha) that lost persistent water, annotated with "
            "radar cause hints (likely plants / likely fill / unclear), a confidence tier (strong / possible) and a "
            "yearly post-monsoon re-check (recheck_status; water_back makes filling less likely). Screening flags, not proof."
        ),
    },
}

def _iso_utc(dt: datetime | None = None) -> str:
    now = dt or datetime.now(timezone.utc)
    return now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _iter_coords(coords: Any):
    if isinstance(coords, (list, tuple)):
        if len(coords) >= 2 and isinstance(coords[0], (int, float)) and isinstance(coords[1], (int, float)):
            yield float(coords[0]), float(coords[1])
        else:
            for item in coords:
                yield from _iter_coords(item)


def _feature_bbox(feat: dict[str, Any]) -> tuple[float, float, float, float] | None:
    geom = feat.get("geometry") or {}
    xs: list[float] = []
    ys: list[float] = []
    for x, y in _iter_coords(geom.get("coordinates")):
        if math.isfinite(x) and math.isfinite(y):
            xs.append(x)
            ys.append(y)
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def _bbox_intersects(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> bool:
    return not (a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3])


def _load_dir_features(folder: Path, id_prop: str, extra_meta_keys: tuple[str, ...] = ()) -> list[dict[str, Any]]:
    if not folder.is_dir():
        return []
    out: list[dict[str, Any]] = []
    for path in sorted(folder.glob("*.geojson")):
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        meta = doc.get("meta") if isinstance(doc, dict) else {}
        if not isinstance(meta, dict):
            meta = {}
        for idx, feat in enumerate(doc.get("features") or []):
            if not isinstance(feat, dict) or not feat.get("geometry"):
                continue
            props = dict(feat.get("properties") or {})
            props.setdefault(id_prop, path.stem)
            for k in extra_meta_keys:
                if k in meta and k not in props:
                    props[k] = meta[k]
            out.append({
                "type": "Feature",
                "id": f"{path.stem}-{idx}",
                "properties": props,
                "geometry": feat["geometry"],
            })
    return out


def load_ogc_collection_features(collection_id: str) -> list[dict[str, Any]] | None:
    """Return all features for a whitelisted OGC collection ID, or None if unknown."""
    if collection_id not in OGC_COLLECTION_DEFS:
        return None

    if collection_id == "monitoring-regions":
        features: list[dict[str, Any]] = []
        for rid, cfg in sorted(database.watched_places().items()):
            w, s, e, n = [float(x) for x in cfg["bbox"]]
            features.append({
                "type": "Feature",
                "id": rid,
                "properties": {
                    "region_id": rid,
                    "label": cfg.get("label", rid),
                    "module": cfg.get("module"),
                    "district": cfg.get("district"),
                    "upazila": cfg.get("upazila"),
                    "river": settings.REGIONS.get(rid, {}).get("river"),
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
                },
            })
        return features

    if collection_id == "bank-risk":
        doc = real_erosion.load_bank_risk()
        if not isinstance(doc, dict):
            return []
        return [
            {
                "type": "Feature",
                "id": feat.get("id") or f"bank-risk-{idx}",
                "properties": dict(feat.get("properties") or {}),
                "geometry": feat["geometry"],
            }
            for idx, feat in enumerate(doc.get("features") or [])
            if isinstance(feat, dict) and feat.get("geometry")
        ]

    if collection_id == "pond-loss":
        return _load_dir_features(
            settings.DATA_DIR / "research" / "pond_loss",
            "site_id",
            ("before_scene", "after_scene"),
        )

    return None


def ogc_collection_metadata(collection_id: str, base_url: str = "") -> dict[str, Any]:
    spec = OGC_COLLECTION_DEFS[collection_id]
    prefix = base_url.rstrip("/")
    return {
        "id": collection_id,
        "title": spec["title"],
        "description": spec["description"],
        "itemType": "feature",
        "crs": ["http://www.opengis.net/def/crs/OGC/1.3/CRS84"],
        "extent": {
            "spatial": {
                "bbox": [[88.0, 20.55, 92.72, 26.66]],
                "crs": "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
            }
        },
        "links": [
            {
                "href": f"{prefix}/api/v1/feeds/ogc/collections/{collection_id}/items",
                "rel": "items",
                "type": "application/geo+json",
                "title": spec["title"],
            }
        ],
    }


def query_ogc_items(
    collection_id: str,
    *,
    bbox: tuple[float, float, float, float] | None = None,
    limit: int = 500,
    offset: int = 0,
    base_url: str = "",
) -> dict[str, Any] | None:
    feats = load_ogc_collection_features(collection_id)
    if feats is None:
        return None
    if bbox is not None:
        feats = [
            f for f in feats
            if (fb := _feature_bbox(f)) is not None and _bbox_intersects(fb, bbox)
        ]
    total = len(feats)
    page = feats[offset: offset + limit]
    prefix = base_url.rstrip("/")
    box = f"&bbox={','.join(str(v) for v in bbox)}" if bbox is not None else ""

    def page_link(rel: str, start: int) -> dict[str, str]:
        return {"href": f"{prefix}/api/v1/feeds/ogc/collections/{collection_id}/items?limit={limit}&offset={start}{box}",
                "rel": rel, "type": "application/geo+json"}

    return {
        "type": "FeatureCollection",
        "features": page,
        "numberMatched": total,
        "numberReturned": len(page),
        "timeStamp": _iso_utc(),
        "links": [
            page_link("self", offset),
            # GIS programs follow this until it is missing
            *([page_link("next", offset + len(page))] if page and offset + len(page) < total else []),
            {
                "href": f"{prefix}/api/v1/feeds/ogc/collections/{collection_id}",
                "rel": "collection",
                "type": "application/json",
            },
        ],
    }
