"""Build 1988-2026 post-monsoon water masks for erosion test reaches outside the Jamuna.

Reuses the Jamuna pipeline unchanged: Sentinel-2 post-monsoon masks 2018-2026
(backfill_sentinel2_multiyr.backfill_pilot), then Landsat 1988-2017 on the same 10 m grid
(backfill_landsat_jamuna.backfill). Outputs go to their own folders so the app's pilots are untouched:

  .data/reference/river_erosion_s2/<site>/...       Sentinel-2 masks
  .data/reference/river_long_masks/<site>.json      combined manifest read by the backtests

The bankline transects run east-west, so they suit north-south rivers. For east-west reaches
(`transpose: True`) the backtest transposes the masks, so transects run north-south across the
north bank.

Then: python scripts/backtest_erosion_pooling.py --in-dir .data/reference/river_long_masks --pilots <sites> --tag rivers
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402
import backfill_sentinel2_multiyr as bs2  # noqa: E402

S2_DIR = settings.DATA_DIR / "reference" / "river_erosion_s2"
LONG_DIR = settings.DATA_DIR / "reference" / "river_long_masks"
SITES = {
    # Lower Meghna at Chandpur: north-south, one of Bangladesh's most active erosion reaches.
    "chandpur_meghna": {"label": "Chandpur · Lower Meghna", "module": "charlife", "center": [23.22, 90.60],
                        "bbox": [90.53, 23.17, 90.67, 23.27], "transpose": False},
    # Padma below Goalundo (checked against the OSM riverbank polygon): flows north-west to south-east;
    # transposed so transects run north-south across the north bank.
    "padma_23p62_90p04": {"label": "Padma below Goalundo", "module": "charlife", "center": [23.62, 90.04],
                          "bbox": [89.97, 23.57, 90.11, 23.67], "transpose": True},
    # Teesta's north-south reach near Dalia / Hatibandha (checked against the OSM riverbank polygon).
    "teesta_26p05_89p11": {"label": "Teesta near Dalia", "module": "charlife", "center": [26.05, 89.11],
                           "bbox": [89.04, 26.00, 89.18, 26.10], "transpose": False},
    # Haimchar upazila (Lower Meghna, south of Chandpur) + ~3 km margin, for the land-area check against
    # the Mendeley Haimchar erosion dataset (1994-2024 land/erosion/accretion areas). Area check only.
    # Jamuna left bank south of Kazipur to below Sirajganj, covering CEGIS hotspots JL06-JL09 (Freihardt & Frey 2023
    # tool), to test whether half-trend picks out the banks CEGIS predicted. North-south reach.
    "jamuna_sirajganj_hotspots": {"label": "Jamuna · Sirajganj (CEGIS hotspots JL06–09)", "module": "charlife",
                                  "center": [24.42, 89.78], "bbox": [89.66, 24.20, 89.90, 24.63], "transpose": False},
    "haimchar_meghna": {"label": "Haimchar · Lower Meghna", "module": "charlife", "center": [23.07, 90.62],
                        "bbox": [90.52, 22.955, 90.72, 23.18], "transpose": False},
    # 10 additional active Bangladesh erosion reaches for scaling 2D JamUNet training (6 -> 16 reaches)
    "jamuna_chilmari": {"label": "Jamuna · Chilmari / Kurigram", "module": "charlife", "center": [25.57, 89.73],
                        "bbox": [89.62, 25.48, 89.84, 25.66], "transpose": False},
    "jamuna_gaibandha": {"label": "Jamuna · Fulchhari / Gaibandha", "module": "charlife", "center": [25.28, 89.72],
                         "bbox": [89.62, 25.18, 89.82, 25.38], "transpose": False},
    "jamuna_bahadurabad": {"label": "Jamuna · Bahadurabad", "module": "charlife", "center": [25.08, 89.74],
                           "bbox": [89.64, 24.98, 89.84, 25.18], "transpose": False},
    "jamuna_chouhali": {"label": "Jamuna · Chouhali", "module": "charlife", "center": [24.11, 89.77],
                        "bbox": [89.66, 24.02, 89.88, 24.20], "transpose": False},
    "jamuna_bera": {"label": "Jamuna · Bera / Nagarbari", "module": "charlife", "center": [23.93, 89.72],
                    "bbox": [89.62, 23.84, 89.82, 24.02], "transpose": False},
    "padma_rajbari": {"label": "Padma · Rajbari / Goalundo", "module": "charlife", "center": [23.79, 89.75],
                      "bbox": [89.64, 23.72, 89.86, 23.86], "transpose": True},
    "padma_munshiganj": {"label": "Padma · Louhajang / Munshiganj", "module": "charlife", "center": [23.47, 90.27],
                         "bbox": [90.16, 23.40, 90.38, 23.54], "transpose": True},
    "padma_shariatpur": {"label": "Padma · Naria / Shariatpur", "module": "charlife", "center": [23.34, 90.46],
                         "bbox": [90.36, 23.26, 90.56, 23.42], "transpose": True},
    # Padma (Ganges) at Rajshahi city: flows roughly west-east (OSM riverbank 24.31-24.37 N); city on the north bank.
    "padma_rajshahi": {"label": "Padma · Rajshahi", "module": "charlife", "center": [24.34, 88.60],
                       "bbox": [88.50, 24.26, 88.70, 24.40], "transpose": True},
    # Ganges (Padma above the Jamuna confluence) between Kushtia and Pabna, added for the CEGIS 2026 sites
    # (docs/guides/cegis-2026-check.md). Flows roughly west-east (HydroRIVERS main stem 24.13 N at 88.8 E,
    # 23.93 N at 89.25 E, 23.88 N at 89.4 E); transposed like Rajshahi.
    "ganges_hardinge": {"label": "Ganges · Hardinge Bridge (Daulatpur / Ishwardi)", "module": "charlife",
                        "center": [24.09, 88.93], "bbox": [88.78, 24.01, 89.08, 24.18], "transpose": True},
    "ganges_pabna": {"label": "Ganges · Pabna (Kushtia Sadar / Sujanagar)", "module": "charlife",
                     "center": [23.93, 89.28], "bbox": [89.08, 23.83, 89.46, 24.03], "transpose": True},
    "meghna_char_bhairabi": {"label": "Lower Meghna · Char Bhairabi", "module": "charlife", "center": [22.84, 90.63],
                             "bbox": [90.52, 22.74, 90.74, 22.95], "transpose": False},
    "meghna_bhola_east": {"label": "Lower Meghna · Bhola East", "module": "charlife", "center": [22.62, 90.77],
                          "bbox": [90.66, 22.50, 90.88, 22.74], "transpose": False},
}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", action="append", choices=list(SITES))
    args = ap.parse_args()
    bs2.OUT_DIR = S2_DIR
    bs2.SEASONS = (("post_monsoon", "10-01", "12-31"),)
    bl.S2_DIR, bl.OUT_DIR = S2_DIR, LONG_DIR
    for site in args.site or list(SITES):
        cfg = {k: v for k, v in SITES[site].items() if k != "transpose"}
        settings.REGIONS[site] = cfg  # backfill_landsat_jamuna reads the bbox from here (in memory only)
        print(f"== {site}: Sentinel-2 2018-2026", flush=True)
        bs2.backfill_pilot(site, cfg)
        print(f"== {site}: Landsat 1988-2017", flush=True)
        recs = bl.backfill(site, range(1988, 2018))
        print(f"== {site}: {len(recs)} post-monsoon masks -> {LONG_DIR / site}", flush=True)


if __name__ == "__main__":
    main()
