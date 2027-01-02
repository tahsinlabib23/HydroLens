"""The few facts behind the "simple answer" card of one place. The words are chosen in the page (placeAnswer.ts)."""
from __future__ import annotations

import json
from typing import Any

from . import real_erosion, settings

LEVELS = ("low", "moderate", "high", "very_high")


def _middle(line: dict[str, Any]) -> dict[str, float]:
    a, b = line["coordinates"][0], line["coordinates"][-1]
    return {"lat": round((a[1] + b[1]) / 2, 5), "lon": round((a[0] + b[0]) / 2, 5)}


def bank_facts(features: list[dict[str, Any]], place_id: str) -> dict[str, Any] | None:
    """Worst stretch of riverbank and the people near all high-risk stretches. None where no bank was scored."""
    return summarise_banks([f for f in features if f["properties"].get("site") == place_id])


def summarise_banks(features: list[dict[str, Any]]) -> dict[str, Any] | None:
    here = [f for f in features if f["properties"].get("p_retreat_gt50m_pct") is not None]
    if not here:
        return None
    worst = max(here, key=lambda f: f["properties"]["p_retreat_gt50m_pct"])
    risky = [f["properties"] for f in here if f["properties"]["level"] in LEVELS[2:]]
    counted = [p for p in risky if p.get("people_low") is not None and p.get("people_high") is not None]
    complete = bool(risky) and len(counted) == len(risky)  # stretches lie side by side, so their people can be added up
    return {
        "level": max((f["properties"]["level"] for f in here), key=LEVELS.index),
        "chance_pct": worst["properties"]["p_retreat_gt50m_pct"],
        "worst": _middle(worst["geometry"]),
        "stretches": len(here),
        "high_stretches": len(risky),
        "people_low": sum(p["people_low"] for p in counted) if complete else None,
        "people_high": sum(p["people_high"] for p in counted) if complete else None,
        "last_year": max(f["properties"]["last_year"] for f in here),
        "less_sure": worst["properties"].get("river") == "teesta",  # held-out score only slightly better than the base rate
    }


def pond_facts(layer: dict[str, Any]) -> dict[str, Any]:
    """Pond warnings still open: spots where water came back after the monsoon are left out."""
    meta = layer.get("meta") or {}
    still = [f["properties"] for f in layer.get("features", []) if f["properties"].get("recheck_status") != "water_back"]
    strong = sum(p.get("tier") == "strong" for p in still)

    def right_in_ten(tier: str) -> int | None:
        t = (meta.get("tiers") or {}).get(tier) or {}
        return round(10 * t["right"] / t["checked"]) if t.get("checked") else None

    return {
        "strong": strong,
        "weaker": len(still) - strong,
        "more_not_shown": (meta.get("spots_found") or 0) > (meta.get("spots_shown") or len(layer.get("features", []))),
        "strong_right_in_10": right_in_ten("strong"),
        "weaker_right_in_10": right_in_ten("possible"),
        "before": meta.get("before_scene"),
        "after": meta.get("after_scene"),
    }


def place_summary(region: dict[str, Any]) -> dict[str, Any]:
    place_id, canal = region["id"], region["module"] == "canalwatch"
    banks = ponds = None
    if canal:
        path = settings.DATA_DIR / "research" / "pond_loss" / f"{place_id}.geojson"
        if path.is_file():
            ponds = pond_facts(json.loads(path.read_text(encoding="utf-8")))
    else:
        banks = bank_facts((real_erosion.load_bank_risk() or {}).get("features", []), place_id)
    return {"id": place_id, "module": region["module"], "banks": banks, "ponds": ponds}
