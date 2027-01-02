"""Homes and people between a riverbank and the far edge of its forecast band.

Buildings: scripts/fetch_river_homes.py (Google + Microsoft + OpenStreetMap, combined by VIDA, ODbL 1.0). In a check of 48
random added ones on satellite photos about 38 were on or beside a visible building and 5 on water or bare sand, so counts
run somewhat high. People: a range between buildings x household size and WorldPop's 2026 map (R2025A v1, 100 m).
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import rasterio
import shapely
from rasterio.features import geometry_mask
from rasterio.warp import transform as warp_transform
from rasterio.windows import Window, from_bounds

from canalwatchai import settings

HOMES = settings.DATA_DIR / "reference" / "river_homes" / "buildings.parquet"
POPULATION = settings.DATA_DIR / "reference" / "worldpop" / "bgd_pop_2026_CN_100m_R2025A_v1.tif"
HOUSEHOLD = 4.3          # people per building, as in the OpenStreetMap exposure index
MIN_CONFIDENCE = 0.7     # Google's own score; the other sources have none
MIN_AREA_M2 = 12.0       # smaller ones are mostly sheds or noise
SUB = 10                 # each 100 m population square is shared out over 10 x 10 cells
VISITS, VISIT_GAP_M = 10, 1000.0


class RiverHomes:
    def __init__(self, homes: Path = HOMES, population: Path = POPULATION):
        import pyarrow.compute as pc
        import pyarrow.parquet as pq
        t = pq.read_table(homes)
        self.covered = shapely.union_all([shapely.box(*b) for b in json.loads(t.schema.metadata[b"boxes"])])
        # Microsoft and OpenStreetMap rows have no score (null): or_kleene keeps them, plain or_ would drop them
        sure = pc.or_kleene(pc.not_equal(t["source"], "google"), pc.greater_equal(t["confidence"], MIN_CONFIDENCE))
        t = t.filter(pc.and_(sure, pc.greater_equal(t["area_m2"], MIN_AREA_M2)))
        self.lon, self.lat = t["lon"].to_numpy(), t["lat"].to_numpy()
        self.tree = shapely.STRtree(shapely.points(self.lon, self.lat))
        self.population = rasterio.open(population)

    def count(self, polygon: dict, mask: np.ndarray, transform, crs) -> dict | None:
        """None when the strip lies outside the downloaded area: nothing was counted there, which is not zero.
        mask: the newest river mask (2 = water); buildings now in the river are left out."""
        area = shapely.make_valid(shapely.geometry.shape(polygon))
        if not self.covered.covers(area):
            return None
        k = self.tree.query(area, predicate="contains")
        if len(k):
            x, y = warp_transform("EPSG:4326", crs, self.lon[k].tolist(), self.lat[k].tolist())
            col, row = (np.floor(v).astype(int) for v in ~transform * (np.array(x), np.array(y)))
            inside = (row >= 0) & (col >= 0) & (row < mask.shape[0]) & (col < mask.shape[1])
            wet = np.zeros(len(k), bool)
            wet[inside] = mask[row[inside], col[inside]] == 2
            k = k[~wet]
        ends = sorted((len(k) * HOUSEHOLD, self._people(area)))
        return {"buildings": int(len(k)), "people_low": round(ends[0]), "people_high": round(ends[1])}

    def _people(self, area) -> float:
        w = from_bounds(*area.bounds, self.population.transform)
        win = Window(int(w.col_off), int(w.row_off), int(w.width) + 2, int(w.height) + 2)
        d = self.population.read(1, window=win, boundless=True, fill_value=0).astype(float)
        d[(d < 0) | ~np.isfinite(d)] = 0
        fine = self.population.window_transform(win) * rasterio.Affine.scale(1 / SUB)
        inside = ~geometry_mask([area], (d.shape[0] * SUB, d.shape[1] * SUB), fine)
        return float((np.kron(d, np.ones((SUB, SUB))) / SUB**2)[inside].sum())


def add_visit_order(feats: list[dict], distance_m) -> None:
    """visit_rank 1..10: high and very high strips by chance x people (middle of the range), at least 1 km apart."""
    def score(f):
        p = f["properties"]
        return p["p_retreat_gt50m_pct"] * (p["people_low"] + p["people_high"])
    chosen: list[tuple[float, float]] = []
    wanted = [f for f in feats if f["properties"]["level"] in ("high", "very_high") and f["properties"].get("people_high")]
    for f in sorted(wanted, key=score, reverse=True):
        (x0, y0), (x1, y1) = f["geometry"]["coordinates"]
        x, y = (x0 + x1) / 2, (y0 + y1) / 2
        if len(chosen) < VISITS and all(distance_m(y, x, b, a) >= VISIT_GAP_M for a, b in chosen):
            chosen.append((x, y))
            f["properties"]["visit_rank"] = len(chosen)
