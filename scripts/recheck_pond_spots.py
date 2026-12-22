"""Look again at every flagged pond / wetland spot after each monsoon (rules: canalwatchai/pond_spots.py).

Reads Sentinel-2 and Sentinel-1 for September-November of the latest finished season at a few points per spot
(Planetary Computer, only the values are kept). Writes recheck_* properties on the map spots and a history per site in
.data/research/pond_loss/rechecks/<site>.json, which also keeps following spots that later drop off the map.

  python scripts/recheck_pond_spots.py                check spots not yet checked for the latest season
  python scripts/recheck_pond_spots.py --backtest     measure the rule on the labelled points (no downloads)
"""
from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import pond_spots as ps, settings  # noqa: E402

LAYERS = settings.DATA_DIR / "research" / "pond_loss"
HISTORY = LAYERS / "rechecks"
EVIDENCE = HISTORY / "evidence.json"


def backtest() -> dict:
    """Rule applied to September-November images after the after-scene, on labelled points the detector flags."""
    import pond_retrain_compare as prc
    from canalwatchai import ground_truth
    d = prc.load_points()
    label = {r["vid"]: r["label"] for r in ground_truth.build(write=False)["rows"]}
    X = prc.fill(d["X"], np.nanmedian(d["X"], axis=0))
    p = np.zeros(len(X))
    for s in np.unique(d["site"]):
        te = d["site"] == s
        p[te] = prc._model().fit(X[~te], d["y"][~te]).predict_proba(X[te])[:, 1]
    flagged = {v for v, q in zip(d["vid"], p) if q >= np.quantile(p[d["scored"]], 0.8)}
    out: dict[str, dict[str, int]] = {}
    seen = set()
    for f in sorted((prc.tst.LAB / "timeseries").glob("*.json")):
        doc = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in doc["points"].items():
            if vid not in flagged or vid in seen:
                continue
            seen.add(vid)
            keep = {k: [r for r in ts.get(k, []) if r[0] > doc["meta"]["after"] and int(r[0][5:7]) in ps.RECHECK_MONTHS]
                    for k in ("s2", "s1")}
            c = out.setdefault(ps.recheck_status([keep])["status"], {"checked": 0, "filled": 0, "choked": 0, "not_real": 0})
            c["checked"] += 1
            c[label[vid] if label[vid] in ("filled", "choked") else "not_real"] += 1
    doc = {"measured": datetime.now(timezone.utc).isoformat(timespec="seconds"), "by_status": out,
           "note": "Same-year images the detector had also read; not yet tested on a later monsoon."}
    ps.write_json(EVIDENCE, doc)
    return doc


def check_site(path: Path, season: int, cat, pool) -> dict | None:
    import canal_timeseries_extract as tse
    fc = json.loads(path.read_text(encoding="utf-8"))
    hist_path = HISTORY / f"{path.stem}.json"
    hist = json.loads(hist_path.read_text(encoding="utf-8")) if hist_path.is_file() else {"site": path.stem, "spots": {}}
    spots = hist["spots"]
    on_map = {}
    for f in fc["features"]:
        sid = ps.spot_id(f["geometry"])
        on_map[sid] = f
        entry = spots.setdefault(sid, {"before": f["properties"]["before"], "checks": {}})
        entry.update(after=f["properties"]["after"], points=ps.sample_points(f["geometry"]))
    start, end = ps.season_window(season)
    todo = [s for s, e in spots.items() if str(season) not in e["checks"] and date.fromisoformat(e["after"]) <= start]
    if todo:
        pts = [(path.stem, "recheck", None, None, f"{s}|{i}", lon, lat)
               for s in todo for i, (lon, lat) in enumerate(spots[s]["points"])]
        series = tse.read_window(cat, pool, pts, start, end)
        if not any(v["s2"] for v in series.values()) or not any(v["s1"] for v in series.values()):
            raise RuntimeError("no usable images read; left for the next run")
        for s in todo:
            res = ps.recheck_status([series[f"{s}|{i}"] for i in range(len(spots[s]["points"]))])
            spots[s]["checks"][str(season)] = {**res, "new_evidence": ps.is_new_evidence(spots[s]["after"], season),
                                               "checked": date.today().isoformat()}
        ps.write_json(hist_path, hist)
    counts: dict[str, int] = {}
    for sid, f in on_map.items():
        if not spots[sid]["checks"]:
            continue
        latest = max(spots[sid]["checks"], key=int)
        c = spots[sid]["checks"][latest]
        f["properties"].update(recheck_status=c["status"], recheck_season=int(latest), recheck_new_evidence=c["new_evidence"],
                               recheck_optical_water_pct=c["optical_water_pct"], recheck_radar_water_pct=c["radar_water_pct"])
        counts[c["status"]] = counts.get(c["status"], 0) + 1
    evidence = json.loads(EVIDENCE.read_text(encoding="utf-8")) if EVIDENCE.is_file() else {}
    fc.setdefault("meta", {})["recheck"] = {"season": season, "counts": counts, "evidence": evidence.get("by_status")}
    ps.write_json(path, fc)
    return counts


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sites", default="")
    ap.add_argument("--season", type=int, help="year of the September-November window (default: latest finished)")
    ap.add_argument("--backtest", action="store_true")
    args = ap.parse_args()
    if args.backtest:
        print(json.dumps(backtest(), indent=1))
        return
    season = args.season or ps.due_season(date.today())
    want = {s for s in args.sites.split(",") if s}
    todo = []
    for f in sorted(LAYERS.glob("*.geojson")):
        if (not want or f.stem in want) and ps.needs_recheck(json.loads(f.read_text(encoding="utf-8")), season):
            todo.append(f)
    print(f"season {season}: {len(todo)} site(s) to check", flush=True)
    if not todo:
        return
    import canal_timeseries_extract as tse
    failed = []
    cat = tse.Client.open(tse.STAC)
    with ThreadPoolExecutor(max_workers=32) as pool:
        for f in todo:
            try:
                print(f"{f.stem[:36]:36s} {check_site(f, season, cat, pool)}", flush=True)
            except Exception as e:  # network drop: keep the old values and carry on
                failed.append(f.stem)
                print(f"{f.stem[:36]:36s} FAILED {type(e).__name__}: {str(e)[:160]}", flush=True)
    if failed:
        raise SystemExit(f"{len(failed)} site(s) failed; run again to retry them")


if __name__ == "__main__":
    main()
