"""Field check: do newspaper erosion reports agree with the satellite record and the bank-risk score?

Events are erosion reports with a named union or upazila and a monsoon year (The Daily Star, and one Friendship
field note), kept in .data/research/news_check/events.json with their URLs and publication dates. Each is placed
with the GADM union / upazila polygons in .data/reference/bamis_admin (no geocoding guesses).

For each event: the v3 backtest cases (scripts/bank_risk_extend.py; targets 2015-2026) whose bank point at the
issue date lies inside the event's unions (1 km buffer, as river banks sit on the union edge) and whose target is
the event's monsoon year, against every other case on the same reach(es) that year:
  satellite  share of > 50 m retreats inside vs outside the reported area
  score      mean held-out v3 probability (fitted without that reach) inside vs outside, and the inside cases'
             average percentile among all cases of that reach-year
Reported events are where erosion was bad, so the satellite should show more retreat there and a useful score
should already have rated those banks higher before the monsoon.

Second pass (fresh hindcast), because transects seeded in 2012 have lost many banks by the 2020s: for an event in
year T, new transects are drawn on the T-1 mask of each reach it touches, the score is refitted on cases with
targets before T only, and the U-Net input comes from the model trained on targets <= 2014. That is the forecast a
user would have had in December T-1, scored on what the T mask showed.

Writes .data/research/news_check/summary.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform as shp_transform, unary_union

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import bank_protection_check as bpc  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import bank_risk_extend as bre  # noqa: E402

DIR = settings.DATA_DIR / "research" / "news_check"
UNIONS = settings.DATA_DIR / "reference" / "bamis_admin" / "bangladesh_union_bounds.json"
BUFFER_M = 1000.0


def polygons(event: dict, feats: list[dict], to_m):
    sel = []
    for f in feats:
        p = f["properties"]
        if p["NAME_2"] != event["district"]:
            continue
        if event.get("unions"):
            if p["NAME_3"] == event["upazila"] and p["NAME_4"] in event["unions"]:
                sel.append(f)
        elif p["NAME_3"] in event["upazilas"]:
            sel.append(f)
    if not sel:
        raise ValueError(f"no polygon for {event['id']}")
    return unary_union([shp_transform(to_m, shape(f["geometry"])) for f in sel]).buffer(BUFFER_M), len(sel)


def fresh_cases(site: str, T: int) -> list[dict]:
    root, river = next((r, g) for s_, r, g, _ in bbc.REACHES if s_ == site)
    old = dict(bre.SEED)
    bre.SEED[site] = T - 1
    try:
        cs = [c for c in bre.collect(site, root, river) if c["target"] == T]
    finally:
        bre.SEED.clear()
        bre.SEED.update(old)
    roots = {r: (rt, bool(__import__("build_river_erosion_masks").SITES.get(r, {}).get("transpose")))
             for r, rt, _, _ in bbc.REACHES}
    bre.unet_features(cs, roots)
    return [c for c in cs if c["unet_p"] is not None]


def compare(cs: list[dict], p: np.ndarray, poly, to_m, reaches_filter=None) -> dict:
    y = np.array([c["retreat_gt50"] for c in cs], float)
    inside = np.array([poly.contains(Point(*to_m(*c["bank_lonlat"]))) for c in cs])
    reaches = sorted({c["reach"] for c, k in zip(cs, inside) if k})
    same = np.array([c["reach"] in reaches for c in cs])
    outside = same & ~inside
    r = {"reaches": reaches, "cases_inside": int(inside.sum()), "cases_outside": int(outside.sum())}
    if inside.any() and outside.any():
        pct = [float((p[same & (np.array([c["reach"] for c in cs]) == cs[i]["reach"])] < p[i]).mean())
               for i in np.flatnonzero(inside)]
        r.update({"obs_gt50_inside_pct": round(100 * float(y[inside].mean()), 1),
                  "obs_gt50_outside_pct": round(100 * float(y[outside].mean()), 1),
                  "pred_inside_pct": round(100 * float(p[inside].mean()), 1),
                  "pred_outside_pct": round(100 * float(p[outside].mean()), 1),
                  "pred_percentile_inside": round(100 * float(np.mean(pct)), 1),
                  "high_or_above_inside": int((p[inside] >= 0.22).sum()),
                  "max_retreat_inside_m": round(float(max(cs[i]["obs_m"] - cs[i]["last_m"] for i in np.flatnonzero(inside))), 1)})
    return r


def main() -> None:
    events = json.loads((DIR / "events.json").read_text(encoding="utf-8"))["events"]
    feats = json.loads(UNIONS.read_text(encoding="utf-8"))["features"]
    to_m = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True).transform
    cases = [c for c in json.loads(bpc.CASES.read_text(encoding="utf-8")) if c["group"] in bre.RIVERS]
    y = np.array([c["retreat_gt50"] for c in cases], float)
    p3 = bpc.held_out(cases, bpc.X_v3(cases), np.array([c["reach"] for c in cases]))
    pts = [Point(*to_m(*c["bank_lonlat"])) for c in cases]
    rows = []
    for ev in events:
        poly, n_poly = polygons(ev, feats, to_m)
        inside = np.array([c["target"] == ev["year"] and poly.contains(pt) for c, pt in zip(cases, pts)])
        reaches = sorted({c["reach"] for c, k in zip(cases, inside) if k})
        same = np.array([c["target"] == ev["year"] and c["reach"] in reaches for c in cases])
        outside = same & ~inside
        r = {"id": ev["id"], "year": ev["year"], "place": ev["place"], "polygons": n_poly, "reaches": reaches,
             "cases_inside": int(inside.sum()), "cases_outside": int(outside.sum())}
        if inside.any() and outside.any():
            pct = []
            for i in np.flatnonzero(inside):
                grp = same & np.array([c["reach"] == cases[i]["reach"] for c in cases])
                pct.append(float((p3[grp] < p3[i]).mean()))
            r.update({"obs_gt50_inside_pct": round(100 * float(y[inside].mean()), 1),
                      "obs_gt50_outside_pct": round(100 * float(y[outside].mean()), 1),
                      "pred_inside_pct": round(100 * float(p3[inside].mean()), 1),
                      "pred_outside_pct": round(100 * float(p3[outside].mean()), 1),
                      "pred_percentile_inside": round(100 * float(np.mean(pct)), 1),
                      "max_retreat_inside_m": round(float(max(cases[i]["obs_m"] - cases[i]["last_m"]
                                                              for i in np.flatnonzero(inside))), 1)})
        rows.append(r)
    ok = [r for r in rows if "obs_gt50_inside_pct" in r]
    # fresh hindcast per event year
    boxes_hit: dict[int, set] = {}
    import rasterio
    from rasterio.warp import transform_bounds
    import backtest_jamuna_long as bjl
    from shapely.geometry import box as sbox
    bx = {}
    for s_, rt, g, _ in bbc.REACHES:
        if g in bre.RIVERS and (rt / f"{s_}.json").is_file():
            sc = dict(bjl.read_scenes(rt, s_, qa=False))
            with rasterio.open(sc[max(sc)].path) as src:
                bx[s_] = shp_transform(to_m, sbox(*transform_bounds(src.crs, "EPSG:4326", *src.bounds)))
    polys = {ev["id"]: polygons(ev, feats, to_m)[0] for ev in events}
    for ev in events:
        for s_, b in bx.items():
            if polys[ev["id"]].intersects(b):
                boxes_hit.setdefault(ev["year"], set()).add(s_)
    fresh_rows = []
    for T in sorted(boxes_hit):
        cs = [c for s_ in sorted(boxes_hit[T]) for c in fresh_cases(s_, T)]
        train = [c for c in cases if c["target"] < T]
        ytr = np.array([c["retreat_gt50"] for c in train], float)
        lr = LogisticRegression(C=bpc.C, max_iter=3000).fit(bpc.X_v3(train), ytr)
        p = lr.predict_proba(bpc.X_v3(cs))[:, 1]
        print(f"year {T}: {len(cs)} fresh cases on {sorted(boxes_hit[T])}, model fitted on {len(train)} earlier cases", flush=True)
        for ev in (e for e in events if e["year"] == T):
            r = {"id": ev["id"], "year": T, "place": ev["place"], **compare(cs, p, polys[ev["id"]], to_m)}
            fresh_rows.append(r)
            print(json.dumps(r), flush=True)
    okf = [r for r in fresh_rows if "obs_gt50_inside_pct" in r]
    summary = {"events": rows, "fresh_hindcast": fresh_rows, "fresh_events_with_cases": len(okf),
               "fresh_satellite_more_retreat_inside": sum(r["obs_gt50_inside_pct"] > r["obs_gt50_outside_pct"] for r in okf),
               "fresh_score_higher_inside": sum(r["pred_inside_pct"] > r["pred_outside_pct"] for r in okf),
               "fresh_mean_percentile_inside": round(float(np.mean([r["pred_percentile_inside"] for r in okf])), 1) if okf else None, "events_with_cases": len(ok),
               "satellite_more_retreat_inside": sum(r["obs_gt50_inside_pct"] > r["obs_gt50_outside_pct"] for r in ok),
               "score_higher_inside": sum(r["pred_inside_pct"] > r["pred_outside_pct"] for r in ok),
               "mean_percentile_inside": round(float(np.mean([r["pred_percentile_inside"] for r in ok])), 1) if ok else None}
    (DIR / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    for r in rows:
        print(json.dumps(r))
    print({k: v for k, v in summary.items() if k != "events"})


if __name__ == "__main__":
    main()
