from __future__ import annotations

from datetime import date, datetime, time, timezone
from functools import lru_cache
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

import planetary_computer
from pystac import Item
from pystac_client import Client

from . import settings


COLLECTIONS = {
    "sentinel-2": {"id": "sentinel-2-l2a", "sensor": "Sentinel-2 MSI", "kind": "optical"},
    "sentinel-1": {"id": "sentinel-1-rtc", "sensor": "Sentinel-1 C-band SAR", "kind": "sar"},
    "landsat": {"id": "landsat-c2-l2", "sensor": "Landsat Collection 2 Level-2", "kind": "optical"},
}
BANGLADESH_TIMEZONE = ZoneInfo("Asia/Dhaka")


@lru_cache(maxsize=1)
def catalog() -> Client:
    return Client.open(settings.STAC_URL, timeout=settings.STAC_TIMEOUT_SECONDS)


def _resolve_collection(name_or_id: str) -> tuple[str, dict[str, str]]:
    if name_or_id in COLLECTIONS:
        config = COLLECTIONS[name_or_id]
    else:
        config = next((value for value in COLLECTIONS.values() if value["id"] == name_or_id), None)
    if not config:
        raise ValueError(f"Unsupported collection: {name_or_id}. Choose {', '.join(COLLECTIONS)}.")
    return config["id"], config


MAX_SCENES = 300  # over a year where several satellite tracks overlap


def search_scenes(region: dict[str, Any], collection_name: str, start: date, end: date,
                  limit: int = 20, max_cloud: float = 80) -> list[dict[str, Any]]:
    collection_id, config = _resolve_collection(collection_name)
    if start > end:
        raise ValueError("The scene start date must be on or before its end date.")
    if not 1 <= limit <= MAX_SCENES:
        raise ValueError(f"Scene search limit must be between 1 and {MAX_SCENES}.")
    query = None
    if config["kind"] == "optical" and collection_id == "sentinel-2-l2a":
        query = {"eo:cloud_cover": {"lt": max_cloud}}
    start_at = datetime.combine(start, time.min, tzinfo=BANGLADESH_TIMEZONE).astimezone(timezone.utc)
    end_at = datetime.combine(end, time.max, tzinfo=BANGLADESH_TIMEZONE).astimezone(timezone.utc)
    search = catalog().search(collections=[collection_id], bbox=region["bbox"],
                              datetime=f"{start_at.isoformat()}/{end_at.isoformat()}",
                              query=query, max_items=limit)
    found = []
    for item in search.items():
        found.append(summarize_item(item, config))
    found.sort(key=lambda scene: scene["datetime"], reverse=True)
    return found


def summarize_item(item: Item, config: dict[str, str]) -> dict[str, Any]:
    props = item.properties
    asset_keys = list(item.assets)
    rendered = item.assets.get("rendered_preview")
    return {
        "id": item.id,
        "collection": item.collection_id or config["id"],
        "sensor": config["sensor"],
        "kind": config["kind"],
        "datetime": item.datetime.isoformat() if item.datetime else props.get("start_datetime"),
        "platform": props.get("platform", "Unknown platform"),
        "cloud_cover": props.get("eo:cloud_cover"),
        "bbox": item.bbox,
        "assets": asset_keys,
        "preview_available": rendered is not None or item.assets.get("thumbnail") is not None,
        "data_status": "public_catalog_metadata",
    }


def get_item(collection_name: str, item_id: str, *, sign_assets: bool = False) -> Item:
    collection_id, _config = _resolve_collection(collection_name)
    item = catalog().get_collection(collection_id).get_item(item_id)
    if item is None:
        raise LookupError(f"Scene {item_id} was not found in {collection_id}.")
    return planetary_computer.sign(item) if sign_assets else item


# How the catalogue should draw each kind of scene. Asking for the drawing directly saves looking the scene up first, and
# it works for Landsat, whose scenes are listed without any picture.
_PICTURE = {
    "sentinel-2-l2a": {"assets": "visual", "asset_bidx": "visual|1,2,3", "nodata": 0},
    "landsat-c2-l2": {"assets": ["red", "green", "blue"], "rescale": "7000,16000", "nodata": 0},
    "sentinel-1-rtc": {"assets": "vv", "rescale": "0,0.4", "nodata": -32768},
}


def picture_url(collection_name: str, item_id: str) -> str:
    collection_id, _config = _resolve_collection(collection_name)
    return "https://planetarycomputer.microsoft.com/api/data/v1/item/preview.jpg?" + urlencode(
        {"collection": collection_id, "item": item_id, **_PICTURE[collection_id], "max_size": 1024}, doseq=True)


def provider_status() -> dict[str, Any]:
    return {
        "name": "Microsoft Planetary Computer STAC",
        "configured": True,
        "authentication": "Anonymous catalog search; assets are signed server-side on read.",
        "collections": {key: {"id": value["id"], "sensor": value["sensor"]} for key, value in COLLECTIONS.items()},
    }
