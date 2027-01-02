"""How far each riverbank really moved between the last two after-monsoon pictures, for the after-monsoon report.

The banks are found on the pictures up to the season before (as the forecasts do), then measured at the same spots on the
newest picture with the same rule. Nothing is forecast here. One measurement is off by about 20 to 30 m, so the site only
counts losses of more than 50 m.

Writes .data/reference/bank_risk/bank_changes.json. Run after build_bank_risk_strips.py (yearly_refresh.py does).
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import bank_forecast as bf  # noqa: E402
from canalwatchai import areas  # noqa: E402
from canalwatchai.pond_spots import write_json  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import build_bank_risk_strips as strips  # noqa: E402
from score_bank_forecasts import outcome  # noqa: E402


def changes(site: str, root: Path, river: str, method: str, newest: int) -> list[dict]:
    scenes = dict(bjl.read_scenes(root, site))
    if newest not in scenes:
        return []
    _, rows = strips.site_features(site, root, river, method, newest - 1)
    with rasterio.open(scenes[newest].path) as src:
        mask, px = src.read(1), src.transform.a
    out = []
    for r in rows:
        if r["last_edge_season"] != newest - 1:
            continue  # last seen earlier: that is not one year's move
        now = outcome(r, mask.T if r["transpose"] else mask, px)
        if now is None:
            continue
        lon, lat = r["bank_point"]
        out.append({"site": site, "lat": round(lat, 5), "lon": round(lon, 5), "kind": r["kind"],
                    "lost_m": round(now - r["last_m"], 1), "at_least": now >= (r["n"] - 1) * px})
    return out


def main() -> None:
    reaches = [r for r in bbc.REACHES if (bf.RISK_DIR / f"prob_{r[0]}.tif").is_file() and (r[1] / f"{r[0]}.json").is_file()]
    newest = max(y for site, root, _, _ in reaches for y, _ in bjl.read_scenes(root, site))
    points = []
    for site, root, river, method in reaches:
        found = changes(site, root, river, method, newest)
        points += found
        print(f"{site}: {len(found)} measured, {sum(p['lost_m'] > 50 for p in found)} lost more than 50 m", flush=True)
    if not points:
        sys.exit("No bank could be measured in both of the last two seasons; the old file is kept.")
    write_json(areas.CHANGES_PATH, {"from": newest - 1, "to": newest, "made_utc": datetime.now(timezone.utc).isoformat(),
                                    "points": points})
    print(f"{len(points)} points, {newest - 1} to {newest} -> {areas.CHANGES_PATH}")


if __name__ == "__main__":
    main()
