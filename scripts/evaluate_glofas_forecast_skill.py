"""14-day skill of GloFAS ensemble forecasts at the Jamuna pilots (Sariakandi, Kazipur).

Reads the files written by scripts/download_glofas_reforecast.py, takes the
GloFAS cell matching each pilot, and scores the forecast probability that daily
discharge reaches the site's 2-year flood (RP2) at each lead from 1 to 14 days.

Truth is GloFAS v4 reanalysis discharge at the same cell (cached by
scripts/evaluate_flood_daily.py); RP2 is recomputed without the forecast's
initialisation year (leave-one-year-out), exactly as in flood-daily-evaluation.md.
Raw thresholds and a lead-dependent multiplicative bias correction (also
leave-one-year-out) are both reported. For leads 1, 3 and 7 the "any day within
L days" window is compared with the statistical outlook (flood_exceedance_v1).

This is model-vs-model verification: it measures GloFAS forecast skill against
GloFAS's own reanalysis, not against BWDB/FFWC gauges.

Outputs: .data/research/glofas_forecast_skill/evaluation.json and
docs/guides/glofas-forecast-skill.md
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import flood_forecast as ff, settings  # noqa: E402
import evaluate_flood_daily as efd  # noqa: E402

DEFAULT_DIR = settings.DATA_DIR / "reference" / "glofas" / "reforecast" / "cems-glofas-reforecast"
OUT_DIR = settings.DATA_DIR / "research" / "glofas_forecast_skill"
REPORT_MD = ROOT / "docs" / "guides" / "glofas-forecast-skill.md"
PILOTS = ("sariakandi", "kazipur")
MAX_LEAD = 14
WINDOW_LEADS = (1, 3, 7)
THRESHOLDS = (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7)


# ------------------------------------------------------------------ NetCDF
def _find(names: list[str], *candidates: str) -> str | None:
    low = {n.lower(): n for n in names}
    for c in candidates:
        if c in low:
            return low[c]
    for n in names:
        if any(c in n.lower() for c in candidates):
            return n
    return None


def _to_dates(var) -> list[date]:
    import netCDF4
    vals = var[:]
    units = getattr(var, "units", "")
    cal = getattr(var, "calendar", "standard")
    out = netCDF4.num2date(np.ravel(vals), units, cal, only_use_cftime_datetimes=False)
    return [date(d.year, d.month, d.day) for d in out]


def _step_days(var) -> np.ndarray:
    vals = np.asarray(var[:], dtype=np.float64).ravel()
    units = getattr(var, "units", "hours").lower()
    if "nanosecond" in units:
        return vals / 8.64e13
    if "second" in units:
        return vals / 86400.0
    if "minute" in units:
        return vals / 1440.0
    if "day" in units:
        return vals
    return vals / 24.0  # hours


def read_forecast_file(path: Path) -> dict[str, Any]:
    """Return {"lat", "lon", "data": {init_date: {lead_days: (members, lat, lon) array}}}."""
    import netCDF4
    with netCDF4.Dataset(path) as ds:
        names = list(ds.variables)
        # dis24 before the GloFAS v5 form change (10 Dec 2026), avg_dis ("average river discharge") after it
        vname = next((n for n in names if n.lower().startswith("dis") or n.lower() == "avg_dis"), None)
        if vname is None:
            raise ValueError(f"{path.name}: no discharge variable (dis24 / avg_dis) among {names}")
        var = ds.variables[vname]
        dims = list(var.dimensions)
        lat_n, lon_n = _find(names, "latitude", "lat"), _find(names, "longitude", "lon")
        lat, lon = np.asarray(ds.variables[lat_n][:]), np.asarray(ds.variables[lon_n][:])
        arr = np.ma.filled(var[:].astype(np.float64), np.nan)
        dim_of = {d.lower(): i for i, d in enumerate(dims)}

        def axis(*cands: str) -> int | None:
            for c in cands:
                for d, i in dim_of.items():
                    if d == c or c in d:
                        return i
            return None

        ax_mem = axis("number", "realization", "ensemble", "member")
        ax_init = axis("forecast_reference_time", "time")
        ax_step = axis("step", "leadtime", "forecast_period")
        ax_lat, ax_lon = axis("latitude", "lat"), axis("longitude", "lon")
        if ax_init is None or ax_lat is None or ax_lon is None:
            raise ValueError(f"{path.name}: unexpected dimensions {dims}")
        init_name = dims[ax_init]
        init_dates = _to_dates(ds.variables[init_name] if init_name in ds.variables
                               else ds.variables[_find(names, "forecast_reference_time", "time")])
        step_name = dims[ax_step] if ax_step is not None else None
        if ax_mem is None:
            arr = np.expand_dims(arr, 0); ax_mem = 0
            ax_init += 1; ax_lat += 1; ax_lon += 1
            ax_step = None if ax_step is None else ax_step + 1
        if ax_step is not None:
            steps = _step_days(ds.variables[step_name]) if step_name in ds.variables else np.arange(1, arr.shape[ax_step] + 1)
        else:
            steps = np.array([0.0])
            arr = np.expand_dims(arr, -1); ax_step = arr.ndim - 1
        arr = np.moveaxis(arr, [ax_init, ax_step, ax_mem, ax_lat, ax_lon], [0, 1, 2, 3, 4])
    data: dict[date, dict[int, np.ndarray]] = defaultdict(dict)
    for i, d0 in enumerate(init_dates):
        for j, s in enumerate(steps):
            lead = int(round(s))
            if 1 <= lead <= MAX_LEAD:
                data[d0][lead] = arr[i, j]
    return {"lat": lat, "lon": lon, "data": data}


def load_forecasts(folder: Path) -> tuple[dict[date, dict[int, np.ndarray]], np.ndarray, np.ndarray, list[str]]:
    merged: dict[date, dict[int, list[np.ndarray]]] = defaultdict(lambda: defaultdict(list))
    lat = lon = None
    files = sorted(folder.glob("*.nc"))
    used = []
    for f in files:
        try:
            got = read_forecast_file(f)
        except Exception as exc:
            print(f"skip {f.name}: {exc}", flush=True)
            continue
        if lat is None:
            lat, lon = got["lat"], got["lon"]
        elif got["lat"].shape != lat.shape or not np.allclose(got["lat"], lat) or not np.allclose(got["lon"], lon):
            print(f"skip {f.name}: grid differs from the first file", flush=True)
            continue
        used.append(f.name)
        for d0, leads in got["data"].items():
            for lead, a in leads.items():
                merged[d0][lead].append(a)
    out = {d0: {lead: np.concatenate(parts, axis=0) for lead, parts in leads.items()} for d0, leads in merged.items()}
    return out, lat, lon, used


# ------------------------------------------------------------------- skill
def _cell_series(fc, iy: int, ix: int) -> dict[date, dict[int, np.ndarray]]:
    return {d0: {lead: a[:, iy, ix] for lead, a in leads.items()} for d0, leads in fc.items()}


def choose_cell(fc, lat, lon, target_lat: float, target_lon: float, truth: dict[str, float]) -> dict[str, Any]:
    """Nearest cell to the reanalysis cell, refined within +-2 cells by best lead-1 agreement with reanalysis."""
    iy0, ix0 = int(np.argmin(np.abs(lat - target_lat))), int(np.argmin(np.abs(lon - target_lon)))
    best = None
    for iy in range(max(0, iy0 - 2), min(len(lat), iy0 + 3)):
        for ix in range(max(0, ix0 - 2), min(len(lon), ix0 + 3)):
            errs = []
            for d0, leads in fc.items():
                if 1 not in leads:
                    continue
                q_obs = truth.get((d0 + timedelta(days=1)).isoformat())
                q_fc = float(np.nanmedian(leads[1][:, iy, ix]))
                if q_obs and q_obs > 0 and q_fc > 0 and math.isfinite(q_fc):
                    errs.append(abs(math.log(q_fc / q_obs)))
            if errs:
                score = float(np.median(errs))
                if best is None or score < best[0]:
                    best = (score, iy, ix)
    if best is None:
        raise SystemExit("No forecast cell overlaps the reanalysis dates; check the downloaded files.")
    _, iy, ix = best
    return {"iy": iy, "ix": ix, "lat": float(lat[iy]), "lon": float(lon[ix]),
            "nearest_lat": float(lat[iy0]), "nearest_lon": float(lon[ix0]),
            "median_abs_log_error_lead1": round(best[0], 4)}


def _metrics(p: np.ndarray, y: np.ndarray, clim: np.ndarray) -> dict[str, Any]:
    yb = y.astype(bool)
    bs, bc = efd._brier(p, y), efd._brier(clim, y)
    best = max(({"p_threshold": t, **efd._contingency(p >= t, yb)} for t in THRESHOLDS), key=lambda c: c["csi"] or 0.0)
    return {"n": int(len(y)), "events": int(y.sum()), "event_rate": round(float(y.mean()), 4),
            "auc": efd._r(efd._auc(p, y)), "brier": round(bs, 4),
            "brier_skill_vs_climatology": round(1 - bs / bc, 3) if bc > 0 else None,
            "at_p_0_5": efd._contingency(p >= 0.5, yb), "best_csi": best}


def evaluate_site(site: str, cell_fc: dict, truth: dict[str, float], thr: dict[int, dict]) -> dict[str, Any]:
    inits = sorted(cell_fc)
    years = np.asarray([d0.year for d0 in inits])
    # lead-dependent bias ratio forecast/reanalysis (median), LOYO
    ratio: dict[int, dict[int, float]] = defaultdict(dict)
    for lead in range(1, MAX_LEAD + 1):
        pairs = []
        for d0 in inits:
            a = cell_fc[d0].get(lead)
            q = truth.get((d0 + timedelta(days=lead)).isoformat())
            if a is not None and q and q > 0:
                pairs.append((d0.year, float(np.nanmedian(a)) / q))
        for yr in set(years.tolist()):
            vals = [r for y, r in pairs if y != yr and math.isfinite(r) and r > 0]
            ratio[lead][yr] = float(np.median(vals)) if vals else 1.0

    per_lead: dict[str, Any] = {}
    for variant in ("raw", "bias_corrected"):
        rows = {}
        for lead in range(1, MAX_LEAD + 1):
            P, Y, Yr = [], [], []
            for d0 in inits:
                a = cell_fc[d0].get(lead)
                q = truth.get((d0 + timedelta(days=lead)).isoformat())
                if a is None or q is None or d0.year not in thr:
                    continue
                rp2 = thr[d0.year]["rp2"]
                cut = rp2 * (ratio[lead][d0.year] if variant == "bias_corrected" else 1.0)
                m = a[np.isfinite(a)]
                if not m.size:
                    continue
                P.append(float(np.mean(m >= cut))); Y.append(q >= rp2); Yr.append(d0.year)
            if not P:
                continue
            P, Y, Yr = np.asarray(P), np.asarray(Y, dtype=np.float64), np.asarray(Yr)
            clim = np.asarray([Y[Yr != yr].mean() if (Yr != yr).any() else Y.mean() for yr in Yr])
            rows[str(lead)] = _metrics(P, Y, clim)
        per_lead[variant] = rows

    # window "any day in 1..L" for comparison with the statistical outlook
    window: dict[str, Any] = {}
    for L in WINDOW_LEADS:
        recs = []
        for d0 in inits:
            leads = cell_fc[d0]
            if any(k not in leads for k in range(1, L + 1)) or d0.year not in thr:
                continue
            qs = [truth.get((d0 + timedelta(days=k)).isoformat()) for k in range(1, L + 1)]
            if any(v is None for v in qs):
                continue
            rp2 = thr[d0.year]["rp2"]
            stack = np.stack([leads[k] for k in range(1, L + 1)], axis=1)  # members x L
            cut = np.asarray([rp2 * ratio[k][d0.year] for k in range(1, L + 1)])
            ok = np.all(np.isfinite(stack), axis=1)
            if not ok.any():
                continue
            p = float(np.mean(np.any(stack[ok] >= cut, axis=1)))
            recs.append((d0, p, max(qs) >= rp2))
        window[f"{L}d"] = recs
    return {"per_lead": per_lead, "window_records": window,
            "bias_ratio_median_by_lead": {str(k): round(float(np.median(list(v.values()))), 3) for k, v in ratio.items()}}


def state_model_loyo(rows: list[dict[str, Any]]) -> dict[tuple[str, str, int], float]:
    """LOYO predictions of the statistical outlook (same method as flood-daily-evaluation)."""
    X = np.asarray([[r[f] for f in efd.FEATURES] for r in rows], dtype=np.float64)
    years = np.asarray([r["year"] for r in rows])
    out: dict[tuple[str, str, int], float] = {}
    for L in WINDOW_LEADS:
        y = np.asarray([r[f"y_{L}d"] for r in rows], dtype=np.float64)
        for yr in np.unique(years):
            tr, te = years != yr, years == yr
            mu, sd = X[tr].mean(0), X[tr].std(0); sd[sd == 0] = 1
            w, b = efd._fit_logistic((X[tr] - mu) / sd, y[tr])
            p = efd._predict((X[te] - mu) / sd, w, b)
            for r, pv in zip([rows[i] for i in np.where(te)[0]], p):
                out[(r["site"], r["date"], L)] = float(pv)
    return out


# ------------------------------------------------------------------ report
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--forecast-dir", type=Path, default=DEFAULT_DIR)
    ap.add_argument("--report", type=Path, default=REPORT_MD)
    ap.add_argument("--out-dir", type=Path, default=OUT_DIR)
    args = ap.parse_args()

    fc, lat, lon, used = load_forecasts(args.forecast_dir)
    if not fc:
        raise SystemExit(f"No readable forecast files in {args.forecast_dir}. Run scripts/download_glofas_reforecast.py first.")
    print(f"loaded {len(used)} files, {len(fc)} initialisation dates", flush=True)

    rows, meta = efd.build_rows()
    state = state_model_loyo([r for r in rows if r["site"] in PILOTS])

    result: dict[str, Any] = {"generated_at_utc": datetime.now(timezone.utc).isoformat(),
                              "forecast_dir": str(args.forecast_dir), "files": used,
                              "init_dates": [min(fc).isoformat(), max(fc).isoformat()], "n_inits": len(fc), "sites": {}}
    for site in PILOTS:
        truth = json.loads((efd.RAW_DIR / f"glofas_{site}.json").read_text(encoding="utf-8"))
        cell_meta = meta[site]["glofas_cell"]
        cell = choose_cell(fc, lat, lon, float(cell_meta["snapped_lat"]), float(cell_meta["snapped_lon"]), truth)
        cell_fc = _cell_series(fc, cell["iy"], cell["ix"])
        thr = efd._loyo_thresholds(truth)
        site_res = evaluate_site(site, cell_fc, truth, thr)
        comp = {}
        for L, recs in site_res.pop("window_records").items():
            Ln = int(L[:-1])
            paired = [(p, y, state[(site, d0.isoformat(), Ln)]) for d0, p, y in recs if (site, d0.isoformat(), Ln) in state]
            if not paired:
                continue
            pg = np.asarray([a for a, _, _ in paired]); yy = np.asarray([b for _, b, _ in paired], dtype=np.float64)
            ps = np.asarray([c for _, _, c in paired])
            clim = np.full(len(yy), yy.mean())
            comp[L] = {"glofas_ensemble": _metrics(pg, yy, clim), "statistical_outlook": _metrics(ps, yy, clim),
                       "average_of_both": _metrics((pg + ps) / 2, yy, clim)}
        site_res["window_vs_statistical_outlook"] = comp
        site_res["cell"] = cell
        result["sites"][site] = site_res

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "evaluation.json").write_text(json.dumps(result, indent=1, default=str), encoding="utf-8")
    write_report(result, args.report)
    print(f"report: {args.report}")


def write_report(res: dict[str, Any], path: Path) -> None:
    L = ["# GloFAS 14-day forecast skill (Jamuna pilots)", "",
         f"*Generated {res['generated_at_utc']} by `scripts/evaluate_glofas_forecast_skill.py`.*", "",
         f"{res['n_inits']} initialisation dates ({res['init_dates'][0]} to {res['init_dates'][1]}) from {len(res['files'])} files. "
         "Event: discharge ≥ the site's 2-year flood (RP2), RP2 recomputed without the initialisation year. "
         "Truth is GloFAS v4 reanalysis at the same cell, so this is model-vs-model verification, not gauge verification.", ""]
    for site, s in res["sites"].items():
        c = s["cell"]
        L += [f"## {site.capitalize()}", "",
              f"Forecast cell {c['lat']:.3f}, {c['lon']:.3f} (lead-1 median |log error| vs reanalysis {c['median_abs_log_error_lead1']}).", "",
              "| Lead (days) | Events / n | AUC | Brier skill | Hit rate @ p≥0.5 | FAR @ p≥0.5 | Best CSI (p) |",
              "|---:|---:|---:|---:|---:|---:|---:|"]
        for lead, m in s["per_lead"].get("bias_corrected", {}).items():
            a, b = m["at_p_0_5"], m["best_csi"]
            L.append(f"| {lead} | {m['events']} / {m['n']} | {m['auc']} | {m['brier_skill_vs_climatology']} | "
                     f"{a['hit_rate']} | {a['false_alarm_ratio']} | {b['csi']} ({b['p_threshold']}) |")
        L += ["", "Bias-corrected thresholds (RP2 × LOYO median forecast/reanalysis ratio). Raw-threshold scores are in the JSON.", ""]
        if s.get("window_vs_statistical_outlook"):
            L += ["Any day within L days, GloFAS ensemble vs the statistical outlook (same dates):", "",
                  "| Window | GloFAS AUC | Outlook AUC | Average AUC | GloFAS Brier skill | Outlook Brier skill | Average Brier skill |",
                  "|---|---:|---:|---:|---:|---:|---:|"]
            for w, m in s["window_vs_statistical_outlook"].items():
                g, o, v = m["glofas_ensemble"], m["statistical_outlook"], m["average_of_both"]
                L.append(f"| {w} | {g['auc']} | {o['auc']} | {v['auc']} | {g['brier_skill_vs_climatology']} | "
                         f"{o['brier_skill_vs_climatology']} | {v['brier_skill_vs_climatology']} |")
            L.append("")
    path.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
