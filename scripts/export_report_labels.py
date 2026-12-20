"""Turn reviewed citizen reports and agency cases into canal labels, so user data can score (and later retrain)
the canal model.

Only reports a reviewer marked `field_verified`, with a GPS point accurate to <= MAX_ACCURACY_M, are used:
  bare_fill, built_surface          -> filled
  vegetation_covered_waterway       -> choked
  bank_erosion                      -> written to erosion_points.csv (a check for the erosion model), not a canal label
  flood_condition and anything else -> ignored
Agency cases have no point location, so they only give a per-site summary (cleared = encroachment confirmed and
removed, dismissed = not confirmed).

Output folder artifacts/canal-label-kit/from-reports/ uses the labelling kit's file names, so the kit's scorer works:
  canal_label_sheet.csv   points with labels (same columns as the hand-label sheet)
  canal_label_key.csv     model chance of loss (before scene of the year-scale pair matched to the report's own date,
                          after scene within 120 days of it; nothing after the report feeds the score), rule outcome
  erosion_points.csv, case_summary.json
Then: .venv\\Scripts\\python.exe scripts\\build_canal_label_kit.py score artifacts\\canal-label-kit\\from-reports\\canal_label_sheet.csv

Reports are public input: never use unreviewed reports, and check that a site isn't dominated by one reporter.
"""
from __future__ import annotations

import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai.database import encroachment_cases, engine, observations, row_dict  # noqa: E402

OUT_DIR = ROOT / "artifacts" / "canal-label-kit" / "from-reports"
MAX_ACCURACY_M = 30.0
CANAL_LABEL = {"bare_fill": "filled", "built_surface": "filled", "vegetation_covered_waterway": "choked"}
SHEET_FIELDS = ["point_id", "site", "canal_name", "longitude", "latitude", "before_date", "after_date",
                "label", "confidence", "imagery_used", "notes"]


def usable_points(rows: list[dict[str, Any]]) -> tuple[list[dict], list[dict], Counter]:
    """Split reviewed reports into canal-label points and erosion points; count why others were dropped."""
    canal, erosion, dropped = [], [], Counter()
    for r in rows:
        if r.get("status") != "field_verified":
            dropped["not field_verified"] += 1
            continue
        g = r.get("geometry_json") or {}
        if g.get("type") != "Point" or len(g.get("coordinates") or []) < 2:
            dropped["no GPS point"] += 1
            continue
        acc = r.get("accuracy_m")
        if acc is None or float(acc) > MAX_ACCURACY_M:
            dropped[f"GPS accuracy missing or > {MAX_ACCURACY_M:.0f} m"] += 1
            continue
        lon, lat = float(g["coordinates"][0]), float(g["coordinates"][1])
        base = {"id": r["id"], "site": r["region_id"], "lon": lon, "lat": lat, "observed_at": r.get("observed_at") or r.get("created_at"),
                "reporter": r.get("reporter") or "", "category": r.get("category"), "accuracy_m": float(acc)}
        if r.get("category") in CANAL_LABEL:
            canal.append({**base, "label": CANAL_LABEL[r["category"]]})
        elif r.get("category") == "bank_erosion":
            erosion.append(base)
        else:
            dropped[f"category {r.get('category')} not used"] += 1
    return canal, erosion, dropped


def case_summary(cases: list[dict[str, Any]]) -> dict[str, dict[str, int]]:
    out: dict[str, Counter] = defaultdict(Counter)
    for c in cases:
        out[c["region_id"]][c.get("status") or "flagged"] += 1
    return {site: dict(cnt) for site, cnt in out.items()}


def main() -> None:
    import build_canal_label_kit as kit
    from evaluate_canal_fill import canal_regions
    with engine.connect() as conn:
        obs = [row_dict(r) for r in conn.execute(select(observations)).all()]
        cases = [row_dict(r) for r in conn.execute(select(encroachment_cases)).all()]
    canal, erosion, dropped = usable_points(obs)
    regions = canal_regions()
    sheet, key = [], []
    # group by (site, matched image pair): each report is scored on images from around its own date
    from datetime import datetime
    by_pair: dict[tuple, list[dict]] = defaultdict(list)
    pairs: dict[tuple, dict] = {}
    for p in canal:
        if p["site"] not in regions:
            dropped[f"site {p['site']} is not a canal site"] += 1
            continue
        try:
            seen = datetime.fromisoformat(str(p["observed_at"]).replace("Z", "+00:00")).date()
        except ValueError:
            dropped["observation date unreadable"] += 1
            continue
        pair = kit.pair_for_date(p["site"], seen)
        if not pair:
            dropped[f"no year-scale image pair within {kit.MATCH_AFTER_DAYS} days of the report"] += 1
            continue
        k = (p["site"], pair["row"]["id"])
        pairs[k] = pair
        by_pair[k].append(p)
    for (site, _aid), pts in by_pair.items():
        pair = pairs[(site, _aid)]
        vals = kit.model_scores(regions[site], pair, [(p["lon"], p["lat"], "") for p in pts])
        top = Counter(p["reporter"] for p in pts).most_common(1)[0]
        if len(pts) >= 5 and top[1] / len(pts) > 0.5:
            print(f"  warning: {site}: {top[1]} of {len(pts)} labels come from one reporter", flush=True)
        for p, v in zip(pts, vals):
            if "model" not in v:
                dropped["no water within 20 m in the before scene"] += 1
                continue
            pid = f"report_{p['id'][:8]}"
            sheet.append({"point_id": pid, "site": site, "canal_name": "", "longitude": round(v["lon"], 6), "latitude": round(v["lat"], 6),
                          "before_date": pair["before"].isoformat(), "after_date": pair["after"].isoformat(), "label": p["label"],
                          "confidence": "high", "imagery_used": f"field report {str(p['observed_at'])[:10]} (verified)",
                          "notes": f"{p['category']}; GPS ±{p['accuracy_m']:.0f} m"})
            key.append({"point_id": pid, "analysis_id": pair["row"]["id"], "sample_stratum": "verified_report",
                        "image_gap_days": pair["gap_days"],
                        "rule_water_loss": int(v.get("water_loss", 0) > 0.5), "model_loss_prob": round(v["model"], 4),
                        "risk_rank_score": round(v.get("proxy", 0.0), 4)})
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with (OUT_DIR / "canal_label_sheet.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=SHEET_FIELDS); w.writeheader(); w.writerows(sheet)
    with (OUT_DIR / "canal_label_key.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["point_id", "analysis_id", "sample_stratum", "image_gap_days", "rule_water_loss",
                                          "model_loss_prob", "risk_rank_score"])
        w.writeheader(); w.writerows(key)
    with (OUT_DIR / "erosion_points.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["id", "site", "lon", "lat", "observed_at", "accuracy_m"])
        w.writeheader(); w.writerows([{k: e[k] for k in ("id", "site", "lon", "lat", "observed_at", "accuracy_m")} for e in erosion])
    summary = {"reports_total": len(obs), "canal_labels": len(sheet), "erosion_points": len(erosion),
               "dropped": dict(dropped), "cases_by_site": case_summary(cases)}
    (OUT_DIR / "case_summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    print(json.dumps(summary, indent=1))
    if len(sheet) >= 20:
        print(f"Score with: python scripts/build_canal_label_kit.py score {OUT_DIR / 'canal_label_sheet.csv'}")


if __name__ == "__main__":
    main()
