"""CoastSat-style sub-pixel riverbank extraction pilot (noise-floor test).

Tests whether extracting sub-pixel banklines from continuous float MNDWI
(CoastSat method: linear sub-pixel crossing + local Otsu threshold, pure NumPy)
reduces HydroLens's bankline measurement noise on zero-erosion dry-season pairs
(December post-monsoon vs. the following March/April dry season) compared to
integer-pixel binary masks.

Why we have to fetch MNDWI rather than reuse .data/reference/ masks:
  The 804 cached files in river_long_masks/ and river_erosion_s2/ are discrete
  uint8 masks (0=nodata, 1=land, 2=water), not continuous float MNDWI. This pilot
  fetches float32 MNDWI on the pilot grid for Sentinel-2 (10 m) and Landsat-8 (30 m
  native + 10 m resampled), caches them under .data/research/coastsat_pilot/cache/,
  and compares four extractors on identical matched transects:
    1. binary_fixed   mndwi >= MNDWI_WATER_THRESHOLD, midpoint pixel edge (baseline)
    2. subpixel_fixed mndwi == MNDWI_WATER_THRESHOLD, linear sub-pixel interpolation
    3. binary_otsu    corridor Otsu threshold on MNDWI, midpoint pixel edge
    4. subpixel_otsu  corridor Otsu threshold on MNDWI, linear sub-pixel interpolation

Outputs .data/research/coastsat_pilot/summary.json and
docs/guides/coastsat-subpixel-pilot.md with an explicit Go / No-Go verdict.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from rasterio.transform import Affine

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402
from canalwatchai.bank_shift import _edge_position  # noqa: E402
from backfill_landsat_jamuna import reference_grid  # noqa: E402
from backtest_jamuna_banklines import Transect, seed_transects  # noqa: E402

NOISE_SUMMARY = settings.DATA_DIR / "research" / "erosion_noise" / "summary.json"
S2_MANIFEST_DIR = settings.DATA_DIR / "reference" / "sentinel2_multiyr"
L_MANIFEST_DIR = settings.DATA_DIR / "reference" / "jamuna_long_masks"
CACHE_DIR = settings.DATA_DIR / "research" / "coastsat_pilot" / "cache"
OUT_JSON = settings.DATA_DIR / "research" / "coastsat_pilot" / "summary.json"
REPORT_MD = ROOT / "docs" / "guides" / "coastsat-subpixel-pilot.md"

LANDSAT_PILOT_YEARS = {
    "sariakandi": [2014, 2015, 2016, 2017],
    "kazipur": [2014, 2015, 2016, 2017],
}


def otsu_threshold(values: np.ndarray, *, nbins: int = 256,
                   vmin: float = -0.6, vmax: float = 0.6) -> float:
    """Pure-NumPy Otsu threshold on continuous MNDWI values."""
    v = values[np.isfinite(values)]
    v = v[(v >= vmin) & (v <= vmax)]
    if v.size < 100:
        return float(settings.MNDWI_WATER_THRESHOLD)
    hist, bin_edges = np.histogram(v, bins=nbins, range=(vmin, vmax))
    hist = hist.astype(np.float64)
    total = hist.sum()
    if total <= 0:
        return float(settings.MNDWI_WATER_THRESHOLD)
    centers = 0.5 * (bin_edges[:-1] + bin_edges[1:])
    w1 = np.cumsum(hist)
    w2 = total - w1
    m1 = np.cumsum(hist * centers)
    total_mean = m1[-1]
    valid = (w1 > 0) & (w2 > 0)
    if not np.any(valid):
        return float(settings.MNDWI_WATER_THRESHOLD)
    mean1 = np.zeros_like(m1)
    mean2 = np.zeros_like(m1)
    mean1[valid] = m1[valid] / w1[valid]
    mean2[valid] = (total_mean - m1[valid]) / w2[valid]
    between = np.zeros_like(m1)
    between[valid] = w1[valid] * w2[valid] * (mean1[valid] - mean2[valid]) ** 2
    idx = int(np.argmax(between))
    thr = float(centers[idx])
    return max(-0.35, min(0.35, thr))


def _binary_codes(mndwi: np.ndarray, valid: np.ndarray, threshold: float) -> np.ndarray:
    codes = np.zeros(mndwi.shape, dtype=np.uint8)
    ok = valid & np.isfinite(mndwi)
    water = ok & (mndwi >= threshold)
    codes[ok & ~water] = 1
    codes[water] = 2
    return codes


def measure_binary(mndwi: np.ndarray, valid: np.ndarray, t: Transect,
                   pixel_m: float, threshold: float) -> float | None:
    prof_m = mndwi[t.row, t.land_col:t.water_col + 1][::-1]
    prof_v = valid[t.row, t.land_col:t.water_col + 1][::-1] & np.isfinite(prof_m)
    codes = np.zeros(prof_m.size, dtype=np.uint8)
    codes[prof_v & (prof_m < threshold)] = 1
    codes[prof_v & (prof_m >= threshold)] = 2
    distances = np.arange(codes.size, dtype=np.float64) * pixel_m
    status, pos = _edge_position(codes, distances, water_codes=(2,), observed_codes=(1, 2))
    return pos if status == "measured" else None


def measure_subpixel(mndwi: np.ndarray, valid: np.ndarray, t: Transect,
                     pixel_m: float, threshold: float) -> float | None:
    """Same validity & single-crossing semantics as _edge_position, with linear interpolation."""
    prof_m = mndwi[t.row, t.land_col:t.water_col + 1][::-1].astype(np.float64)
    prof_v = valid[t.row, t.land_col:t.water_col + 1][::-1] & np.isfinite(prof_m)
    if not prof_v[0] or prof_m[0] < threshold:
        return None
    distances = np.arange(prof_m.size, dtype=np.float64) * pixel_m
    crossings: list[float] = []
    for i in range(1, prof_m.size):
        if not prof_v[i]:
            return None
        w_prev = prof_m[i - 1] >= threshold
        w_curr = prof_m[i] >= threshold
        if w_prev != w_curr:
            v0, v1 = prof_m[i - 1], prof_m[i]
            denom = v1 - v0
            frac = 0.5 if abs(denom) < 1e-9 else float(np.clip((threshold - v0) / denom, 0.0, 1.0))
            crossings.append(float(distances[i - 1] + frac * (distances[i] - distances[i - 1])))
    if len(crossings) != 1:
        return None
    return crossings[0]


def corridor_otsu(mndwi: np.ndarray, valid: np.ndarray, transects: list[Transect]) -> float:
    """Compute local CoastSat-style Otsu threshold along the riverbank corridor of transects."""
    samples = []
    for t in transects:
        seg = mndwi[t.row, t.land_col:t.water_col + 1]
        ok = valid[t.row, t.land_col:t.water_col + 1] & np.isfinite(seg)
        if np.any(ok):
            samples.append(seg[ok])
    if not samples:
        return float(settings.MNDWI_WATER_THRESHOLD)
    return otsu_threshold(np.concatenate(samples))


def _make_grid_res(pilot: str, res_m: float) -> dict[str, Any]:
    g = reference_grid(pilot)
    if abs(res_m - float(g["transform"].a)) < 0.1:
        return g
    t = g["transform"]
    left, top = t.c, t.f
    right = left + g["width"] * float(t.a)
    bottom = top + g["height"] * float(t.e)
    w = max(1, int(round((right - left) / res_m)))
    h = max(1, int(round((top - bottom) / res_m)))
    new_t = Affine(res_m, 0.0, left, 0.0, -res_m, top)
    prof = {**g["profile"], "transform": new_t, "width": w, "height": h}
    return {"crs": g["crs"], "transform": new_t, "width": w, "height": h,
            "pixel_area_m2": res_m * res_m, "profile": prof}


def _fetch_or_load_mndwi(cache_key: str, collection: str, scene_id: str,
                         grid: dict[str, Any]) -> tuple[np.ndarray, np.ndarray] | None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / f"{cache_key}.npz"
    if cache_path.is_file():
        z = np.load(cache_path)
        return z["mndwi"].astype(np.float32), z["valid"].astype(bool)
    item = catalog.get_item(collection, scene_id)
    if item is None:
        return None
    stack, _ = analysis._read_optical(item, grid)
    idx = processing.optical_indices(stack)
    mndwi = idx["mndwi"].astype(np.float32)
    valid = idx["valid"].astype(bool)
    np.savez_compressed(cache_path, mndwi=mndwi, valid=valid)
    return mndwi, valid


def _find_landsat_spring_scene(pilot: str, dec_year: int) -> tuple[str, str] | None:
    region = settings.REGIONS[pilot]
    stac = catalog.catalog()
    target = date(dec_year + 1, 3, 25)
    window = f"{(target - timedelta(days=30)).isoformat()}/{(target + timedelta(days=30)).isoformat()}"
    items = list(stac.search(
        collections=["landsat-c2-l2"],
        bbox=region["bbox"],
        datetime=window,
        query={"eo:cloud_cover": {"lt": 30}},
        max_items=15,
    ).items())
    if not items:
        return None

    def rank(it):
        d = it.datetime.date()
        is_l89 = it.properties.get("platform") in ("landsat-8", "landsat-9")
        slc_off = it.properties.get("platform") == "landsat-7"
        return (not is_l89, slc_off, abs((d - target).days) // 7, float(it.properties.get("eo:cloud_cover", 100)))

    best = sorted(items, key=rank)[0]
    return best.id, best.datetime.date().isoformat()


def _bootstrap_delta_ci(base_vals: np.ndarray, new_vals: np.ndarray,
                        stat_fn, n_boot: int = 2000, seed: int = 42) -> tuple[float, float]:
    rng = np.random.default_rng(seed)
    n = base_vals.size
    if n < 5:
        return (0.0, 0.0)
    deltas = np.empty(n_boot, dtype=np.float64)
    for b in range(n_boot):
        idx = rng.integers(0, n, size=n)
        deltas[b] = stat_fn(new_vals[idx]) - stat_fn(base_vals[idx])
    lo, hi = np.percentile(deltas, (2.5, 97.5))
    return round(float(lo), 2), round(float(hi), 2)


def _summarize_group(rows: list[dict[str, float]], label: str) -> dict[str, Any]:
    methods = ("binary_fixed", "subpixel_fixed", "binary_otsu", "subpixel_otsu")
    # Strict intersection of transects measured by all methods for apples-to-apples pairing
    matched = [r for r in rows if all(m in r for m in methods)]
    if not matched:
        return {"label": label, "n_matched": 0}
    arrays = {m: np.asarray([r[m] for r in matched], dtype=np.float64) for m in methods}
    base = arrays["binary_fixed"]
    out: dict[str, Any] = {"label": label, "n_matched": len(matched), "methods": {}}
    p90_fn = lambda x: float(np.percentile(x, 90))
    for m, arr in arrays.items():
        med = float(np.median(arr))
        mean = float(arr.mean())
        p90 = float(np.percentile(arr, 90))
        entry: dict[str, Any] = {
            "median_abs_diff_m": round(med, 2),
            "mean_abs_diff_m": round(mean, 2),
            "p90_abs_diff_m": round(p90, 2),
        }
        if m != "binary_fixed":
            med_b = float(np.median(base))
            p90_b = float(np.percentile(base, 90))
            entry["delta_median_m"] = round(med - med_b, 2)
            entry["delta_median_pct"] = round(100.0 * (med - med_b) / med_b, 1) if med_b > 0 else 0.0
            entry["delta_median_95ci"] = list(_bootstrap_delta_ci(base, arr, np.median))
            entry["delta_p90_m"] = round(p90 - p90_b, 2)
            entry["delta_p90_pct"] = round(100.0 * (p90 - p90_b) / p90_b, 1) if p90_b > 0 else 0.0
            entry["delta_p90_95ci"] = list(_bootstrap_delta_ci(base, arr, p90_fn))
        out["methods"][m] = entry
    return out


def _eval_pair(pilot: str, label: str, sensor_tag: str, d0: str, d1: str,
               m0: np.ndarray, v0: np.ndarray, m1: np.ndarray, v1: np.ndarray,
               pixel_m: float) -> tuple[dict[str, Any], list[dict[str, float]]]:
    fixed_thr = float(settings.MNDWI_WATER_THRESHOLD)
    base_mask0 = _binary_codes(m0, v0, fixed_thr)
    transects = seed_transects(base_mask0, pixel_m, pixel_m)
    otsu0 = corridor_otsu(m0, v0, transects)
    otsu1 = corridor_otsu(m1, v1, transects)

    per_transect: list[dict[str, float]] = []
    counts = {m: 0 for m in ("binary_fixed", "subpixel_fixed", "binary_otsu", "subpixel_otsu")}
    for t in transects:
        rec: dict[str, float] = {}
        pairs = {
            "binary_fixed": (measure_binary(m0, v0, t, pixel_m, fixed_thr),
                             measure_binary(m1, v1, t, pixel_m, fixed_thr)),
            "subpixel_fixed": (measure_subpixel(m0, v0, t, pixel_m, fixed_thr),
                               measure_subpixel(m1, v1, t, pixel_m, fixed_thr)),
            "binary_otsu": (measure_binary(m0, v0, t, pixel_m, otsu0),
                            measure_binary(m1, v1, t, pixel_m, otsu1)),
            "subpixel_otsu": (measure_subpixel(m0, v0, t, pixel_m, otsu0),
                              measure_subpixel(m1, v1, t, pixel_m, otsu1)),
        }
        for name, (a, b) in pairs.items():
            if a is not None and b is not None:
                rec[name] = abs(b - a)
                counts[name] += 1
        if rec:
            per_transect.append(rec)

    matched = [r for r in per_transect if all(k in r for k in counts)]
    pair_meta: dict[str, Any] = {
        "pilot": pilot,
        "sensor": sensor_tag,
        "pixel_m": round(pixel_m, 2),
        "december": d0,
        "dry_season": d1,
        "seeded_transects": len(transects),
        "matched_transects": len(matched),
        "otsu_dec_thr": round(otsu0, 3),
        "otsu_dry_thr": round(otsu1, 3),
    }
    if matched:
        for k in counts:
            arr = np.asarray([r[k] for r in matched])
            pair_meta[k] = {
                "median_m": round(float(np.median(arr)), 2),
                "mean_m": round(float(arr.mean()), 2),
                "p90_m": round(float(np.percentile(arr, 90)), 2),
            }
    print(f"  [{sensor_tag}] {pilot} {d0} vs {d1} (n={len(matched)}, otsu={otsu0:.2f}/{otsu1:.2f}): "
          + (f"bin={pair_meta['binary_fixed']['median_m']}m sub={pair_meta['subpixel_fixed']['median_m']}m "
             f"otsu_sub={pair_meta['subpixel_otsu']['median_m']}m" if matched else "no matched transects"),
          flush=True)
    return pair_meta, per_transect


def main() -> None:
    noise = json.loads(NOISE_SUMMARY.read_text(encoding="utf-8"))
    s2_manifests = {
        p: {r["date"]: r for r in json.loads((S2_MANIFEST_DIR / f"{p}.json").read_text(encoding="utf-8"))["observations"]}
        for p in ("sariakandi", "kazipur")
    }
    l_manifests = {
        p: {int(r["year"]): r for r in json.loads((L_MANIFEST_DIR / f"{p}.json").read_text(encoding="utf-8"))["observations"]
            if r.get("source") == "landsat"}
        for p in ("sariakandi", "kazipur")
    }

    pair_records: list[dict[str, Any]] = []
    s2_rows: list[dict[str, float]] = []
    l30_rows: list[dict[str, float]] = []
    l10_rows: list[dict[str, float]] = []

    print("1. Evaluating Sentinel-2 (10 m) dry-season pairs...", flush=True)
    for pair in noise["pairs"]:
        pilot = pair["pilot"]
        d0, d1 = pair["december"], pair["dry_season"]
        r0 = s2_manifests[pilot].get(d0)
        r1 = s2_manifests[pilot].get(d1)
        if not r0 or not r1:
            continue
        grid = reference_grid(pilot)
        px = float(grid["transform"].a)
        res0 = _fetch_or_load_mndwi(f"s2_{pilot}_{d0}", "sentinel-2-l2a", r0["scene_id"], grid)
        res1 = _fetch_or_load_mndwi(f"s2_{pilot}_{d1}", "sentinel-2-l2a", r1["scene_id"], grid)
        if res0 is None or res1 is None:
            continue
        pm, rows = _eval_pair(pilot, "s2_10m", "sentinel2_10m", d0, d1, res0[0], res0[1], res1[0], res1[1], px)
        pair_records.append(pm)
        s2_rows.extend(rows)

    print("\n2. Evaluating Landsat-8 (30 m native + 10 m bilinear) dry-season pairs...", flush=True)
    for pilot, years in LANDSAT_PILOT_YEARS.items():
        grid30 = _make_grid_res(pilot, 30.0)
        grid10 = reference_grid(pilot)
        px30 = float(grid30["transform"].a)
        px10 = float(grid10["transform"].a)
        for y in years:
            dec_rec = l_manifests[pilot].get(y)
            if not dec_rec:
                continue
            spring = _find_landsat_spring_scene(pilot, y)
            if not spring:
                continue
            spring_id, spring_date = spring
            d0 = dec_rec["date"]

            # Native 30 m
            res0_30 = _fetch_or_load_mndwi(f"ls30_{pilot}_{d0}", "landsat-c2-l2", dec_rec["scene_id"], grid30)
            res1_30 = _fetch_or_load_mndwi(f"ls30_{pilot}_{spring_date}", "landsat-c2-l2", spring_id, grid30)
            if res0_30 is not None and res1_30 is not None:
                pm, rows = _eval_pair(pilot, "ls_30m", "landsat_30m_native", d0, spring_date,
                                      res0_30[0], res0_30[1], res1_30[0], res1_30[1], px30)
                pair_records.append(pm)
                l30_rows.extend(rows)

            # 10 m bilinearly resampled (matches backfill_landsat_jamuna.py grid)
            res0_10 = _fetch_or_load_mndwi(f"ls10_{pilot}_{d0}", "landsat-c2-l2", dec_rec["scene_id"], grid10)
            res1_10 = _fetch_or_load_mndwi(f"ls10_{pilot}_{spring_date}", "landsat-c2-l2", spring_id, grid10)
            if res0_10 is not None and res1_10 is not None:
                pm, rows = _eval_pair(pilot, "ls_10m", "landsat_10m_bilinear", d0, spring_date,
                                      res0_10[0], res0_10[1], res1_10[0], res1_10[1], px10)
                pair_records.append(pm)
                l10_rows.extend(rows)

    summary = {
        "sentinel2_10m": _summarize_group(s2_rows, "Sentinel-2 10 m"),
        "landsat_30m_native": _summarize_group(l30_rows, "Landsat 30 m native"),
        "landsat_10m_bilinear": _summarize_group(l10_rows, "Landsat 10 m bilinear (app grid)"),
        "pairs": pair_records,
    }

    # Go / No-Go verdict
    l30_m = summary["landsat_30m_native"].get("methods", {})
    s2_m = summary["sentinel2_10m"].get("methods", {})
    l30_best_drop = min(
        l30_m.get("subpixel_fixed", {}).get("delta_median_pct", 0.0),
        l30_m.get("subpixel_otsu", {}).get("delta_median_pct", 0.0),
    )
    l30_p90_drop = min(
        l30_m.get("subpixel_fixed", {}).get("delta_p90_pct", 0.0),
        l30_m.get("subpixel_otsu", {}).get("delta_p90_pct", 0.0),
    )
    go = (l30_best_drop <= -15.0) or (l30_p90_drop <= -15.0)
    summary["verdict"] = {
        "go_for_full_rebuild": bool(go),
        "criterion": ">= 15% reduction in Landsat 30 m median or p90 stable-bank noise",
        "landsat_30m_best_median_delta_pct": l30_best_drop,
        "landsat_30m_best_p90_delta_pct": l30_p90_drop,
        "s2_10m_subpixel_fixed_delta_pct": s2_m.get("subpixel_fixed", {}).get("delta_median_pct"),
        "s2_10m_subpixel_otsu_delta_pct": s2_m.get("subpixel_otsu", {}).get("delta_median_pct"),
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    _write_report(summary)
    print("\nSummary verdict:", json.dumps(summary["verdict"], indent=2), flush=True)


def _write_report(summary: dict[str, Any]) -> None:
    lines = [
        "# CoastSat Sub-Pixel Riverbank Pilot (Noise-Floor Test)",
        "",
        "*Generated by `scripts/test_coastsat_subpixel_bankline.py`.* Evaluates whether extracting "
        "sub-pixel water edges from continuous float MNDWI (CoastSat linear interpolation + local corridor "
        "Otsu threshold) lowers bankline measurement noise on zero-erosion dry-season pairs "
        "(December post-monsoon vs. the following March/April).",
        "",
        "Because HydroLens's existing `river_long_masks/` and `river_erosion_s2/` files store discrete "
        "`uint8` masks (`0/1/2`), this pilot fetched continuous float32 MNDWI on `sariakandi` and `kazipur` "
        "across Sentinel-2 (10 m) and Landsat-8 (30 m native + 10 m bilinear).",
        "",
        "## Summary Results (Matched Transects)",
        "",
        "| Sensor / Grid | Matched transects | Method | Median diff | Mean diff | 90th pct | Delta median vs baseline (95% CI) |",
        "|---|---:|---|---:|---:|---:|---|",
    ]
    for key in ("sentinel2_10m", "landsat_30m_native", "landsat_10m_bilinear"):
        grp = summary.get(key, {})
        n = grp.get("n_matched", 0)
        if not n:
            continue
        for m_name, m_stats in grp.get("methods", {}).items():
            if m_name == "binary_fixed":
                delta_str = "baseline"
            else:
                ci = m_stats.get("delta_median_95ci", [0, 0])
                delta_str = f"{m_stats['delta_median_m']:+.2f} m ({m_stats['delta_median_pct']:+.1f}%, CI [{ci[0]:+.2f}, {ci[1]:+.2f}])"
            lines.append(
                f"| {grp['label']} | {n} | `{m_name}` | {m_stats['median_abs_diff_m']} m | "
                f"{m_stats['mean_abs_diff_m']} m | {m_stats['p90_abs_diff_m']} m | {delta_str} |"
            )

    v = summary["verdict"]
    lines += [
        "",
        "## Go / No-Go Verdict",
        "",
        f"- **Criterion:** `{v['criterion']}`",
        f"- **Decision:** **{'GO — sub-pixel extraction helps significantly on Landsat 30 m' if v['go_for_full_rebuild'] else 'NO-GO / KEEP CURRENT — dominant error is water-stage/sandbar shift, not pixel snapping'}**",
        f"- **Landsat 30 m best delta:** median `{v['landsat_30m_best_median_delta_pct']:+.1f}%`, p90 `{v['landsat_30m_best_p90_delta_pct']:+.1f}%`",
        f"- **Sentinel-2 10 m subpixel_fixed delta:** `{v['s2_10m_subpixel_fixed_delta_pct']}%`; `subpixel_otsu` delta: `{v['s2_10m_subpixel_otsu_delta_pct']}%`",
        "",
    ]
    REPORT_MD.parent.mkdir(parents=True, exist_ok=True)
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
