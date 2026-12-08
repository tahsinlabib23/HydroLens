"""Honest evaluation of the canal-fill predictor (CanalFillMLP v1) against simple baselines.

The v1 metrics (ROC-AUC 0.911) came from a random 16-pixel block split inside the
same scenes, with duplicate scene pairs counted several times. This script:

* de-duplicates rasters by (region, before scene, after scene);
* records each pair's interval in days (5-day "losses" are mostly noise, not fill);
* evaluates with leave-one-pilot-out and leave-one-scene-pair-out splits;
* compares the MLP with a logistic regression and with one-feature baselines
  (low before-water-fraction, low before-MNDWI, low JRC occurrence).

Labels are the app's threshold rules (water loss + NDBI/BSI or NDVI), not field
truth, so every number here measures agreement with a rule-defined outcome.

Writes .data/research/canal_fill_eval/evaluation.json and
docs/guides/canal-fill-evaluation.md.
"""
from __future__ import annotations

import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import torch
import torch.nn.functional as F
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import exposure, ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from train_canal_fill_ml import FEATURE_NAMES, CanalFillMLP, _confirm_mndwi, _corridor_mask_for_raster  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "canal_fill_eval"
REPORT_MD = ROOT / "docs" / "guides" / "canal-fill-evaluation.md"
MAX_PER_RASTER = 4000
WATER_THRESHOLD = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))  # same rule analysis.py uses for "water"
LONG_INTERVAL_DAYS = 180


def _scene_date(item_id: str) -> date | None:
    m = re.search(r"_(\d{8})T", item_id or "")
    return datetime.strptime(m.group(1), "%Y%m%d").date() if m else None


TRAINING_FILE = settings.DATA_DIR / "research" / "canal_fill_eval" / "training_sites.json"
SAR_CACHE = settings.DATA_DIR / "research" / "canal_fill_eval" / "sar_cache"


def canal_regions() -> dict[str, list[float]]:
    """Dashboard canal pilots plus the extra training sites (region id -> bbox)."""
    from canalwatchai.database import regions as regions_table
    out = {rid: reg["bbox"] for rid, reg in settings.REGIONS.items() if reg.get("module") == "canalwatch"}
    if TRAINING_FILE.is_file():
        ids = list(json.loads(TRAINING_FILE.read_text(encoding="utf-8")).values())
        with engine.connect() as conn:
            for r in conn.execute(select(regions_table).where(regions_table.c.id.in_(ids))).all():
                out[r.id] = list(row_dict(r)["bbox"])
    return out


def sar_before(analysis_id: str, bbox: list[float], before: date, grid: dict[str, Any]):
    """Sentinel-1 RTC VV/VH (dB) within 6 days of the earlier optical scene, on the raster grid; cached."""
    SAR_CACHE.mkdir(parents=True, exist_ok=True)
    cache = SAR_CACHE / f"{analysis_id}.npz"
    if cache.is_file():
        z = np.load(cache)
        return (z["vv"], z["vh"]) if z["vv"].size else None
    from datetime import timedelta
    from canalwatchai import analysis, catalog
    vv = vh = np.zeros(0, dtype=np.float32)
    try:
        items = list(catalog.catalog().search(
            collections=["sentinel-1-rtc"], bbox=bbox,
            datetime=f"{(before - timedelta(days=6)).isoformat()}/{(before + timedelta(days=6)).isoformat()}",
            max_items=10).items())
        items.sort(key=lambda it: abs((it.datetime.date() - before).days))
        for it in items[:2]:
            a, b, valid = analysis._read_sar(it, grid)
            if float(np.mean(valid)) > 0.5:
                vv = np.where(valid, a, np.nan).astype(np.float32)
                vh = np.where(valid, b, np.nan).astype(np.float32)
                break
    except Exception as exc:
        print(f"  SAR read failed for {analysis_id}: {type(exc).__name__}", flush=True)
    np.savez_compressed(cache, vv=vv, vh=vh)
    return (vv, vh) if vv.size else None


def extract(min_interval_days: int = 0, with_sar: bool = False, labels: str = "rule") -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    region_bbox = canal_regions()
    regions = list(region_bbox)
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(
            select(analyses).where(analyses.c.region_id.in_(regions)).order_by(analyses.c.created_at.asc())).all()]

    density: dict[str, float] = {}
    for rid in regions:
        bbox = region_bbox[rid]
        area_km2 = max(0.1, abs(bbox[2] - bbox[0]) * 102.0 * abs(bbox[3] - bbox[1]) * 110.6)
        try:
            density[rid] = min(2.0, (float(exposure.query_exposure_bbox(*bbox).get("buildings") or 0) / area_km2) / 1000.0)
        except Exception:
            density[rid] = 0.5

    rng = np.random.default_rng(42)
    seen: set[tuple[str, str, str]] = set()
    samples: list[dict[str, Any]] = []
    rasters: list[dict[str, Any]] = []
    for rec in rows:
        key = (rec["region_id"], rec.get("before_item") or "", rec.get("after_item") or "")
        duplicate = key in seen  # an earlier copy of this exact pair was already used
        b_date, a_date = _scene_date(key[1]), _scene_date(key[2])
        interval = (a_date - b_date).days if b_date and a_date else None
        info = {"analysis_id": rec["id"], "region": key[0], "before": str(b_date), "after": str(a_date),
                "interval_days": interval, "duplicate_of_earlier_pair": duplicate, "used": False}
        rasters.append(info)
        if interval is not None and interval < min_interval_days:
            info["skipped_reason"] = f"interval < {min_interval_days} d"
            continue
        if duplicate or not rec.get("after_raster"):
            continue
        path = settings.RESULTS_DIR / rec["after_raster"]
        if not path.is_file():
            continue
        with rasterio.open(path) as src:
            bidx = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
            need = ("before_mndwi", "after_mndwi", "after_ndbi", "after_bsi", "after_ndvi",
                    "before_subpixel_water_fraction", "subpixel_ndbi_change",
                    "before_subpixel_unmixing_residual_rmse", "valid_pair_mask", "water_loss")
            if not all(k in bidx for k in need):
                continue
            # rasters store nodata as -9999; turn it into NaN so it is excluded, not used as a feature value
            rd = lambda n: _nodata_to_nan(src.read(bidx[n], masked=False).astype(np.float32))  # noqa: E731
            bm, am, andbi, absi, andvi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("after_bsi"), rd("after_ndvi")
            bsp, dndbi, brmse = rd("before_subpixel_water_fraction"), rd("subpixel_ndbi_change"), rd("before_subpixel_unmixing_residual_rmse")
            vmask, wloss = rd("valid_pair_mask") > 0.5, rd("water_loss") > 0.5
            h, w = src.height, src.width
            jrc = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
            corr, core = _corridor_mask_for_raster(region_bbox[key[0]], (h, w), src.crs, src.transform)
            grid = {"crs": src.crs.to_string(), "transform": src.transform, "width": w, "height": h}
        bndbi = np.where(np.isfinite(andbi) & np.isfinite(dndbi), andbi - dndbi, np.nan)
        valid = (vmask & corr & np.isfinite(bm) & np.isfinite(am) & np.isfinite(bndbi) & np.isfinite(bsp)
                 & np.isfinite(brmse) & (bm >= WATER_THRESHOLD))
        # only pixels that were water by the analysis's own rule (MNDWI >= threshold) can be labelled
        # "lost", so only those are candidates; marginal pixels below it were guaranteed "remained" labels
        if int(valid.sum()) < 30:
            continue
        is_bare = wloss & ((andbi >= 0.0) | (absi >= 0.05))
        is_veg = wloss & ~is_bare & (andvi >= 0.25)
        label = np.full((h, w), -1, dtype=np.int64)
        label[valid & ~wloss & (am >= 0.02)] = 0
        label[valid & is_bare] = 1
        label[valid & is_veg] = 2
        if labels == "persistent":
            if a_date is None:
                info["skipped_reason"] = "missing after_date"
                continue
            conf = _confirm_mndwi(rows, key[0], a_date, (h, w))
            if conf is None:
                info["skipped_reason"] = "no confirming post-monsoon scene (270-500d)"
                continue
            known = np.isfinite(conf)
            still_dry = known & (conf < WATER_THRESHOLD)
            lab_p = np.full((h, w), -1, dtype=np.int64)
            lab_p[(label == 0) & known] = 0
            lab_p[(label == 1) & still_dry] = 1
            lab_p[(label == 2) & still_dry] = 2
            lab_p[(label > 0) & known & ~still_dry] = 0
            label = lab_p
            if int((label >= 0).sum()) < 30:
                info["skipped_reason"] = "< 30 confirmed pixels"
                continue
        rr, cc = np.where(label >= 0)
        if rr.size > MAX_PER_RASTER:
            pick = rng.choice(rr.size, size=MAX_PER_RASTER, replace=False)
            rr, cc = rr[pick], cc[pick]
        dry = 1.0 if a_date and a_date.month in (11, 12, 1, 2, 3, 4) else 0.0
        sar = sar_before(rec["id"], region_bbox[key[0]], b_date, grid) if (with_sar and b_date) else None
        info["sar_available"] = sar is not None
        info["used"] = True
        seen.add(key)
        info["samples"] = int(rr.size)
        info["loss_share"] = round(float(np.mean(label[rr, cc] > 0)), 4)
        for r, c in zip(rr.tolist(), cc.tolist()):
            samples.append({
                "region": key[0], "pair": f"{key[0]}|{key[1]}|{key[2]}", "interval_days": interval,
                "after_year": a_date.year if a_date else 0,
                "x": [float(bm[r, c]), float(bndbi[r, c]), float(bsp[r, c]), float(brmse[r, c]), float(jrc[r, c]),
                      float(core[r, c]), density[key[0]], dry],
                "y": int(label[r, c]),
                "sar": [float(sar[0][r, c]), float(sar[1][r, c])] if sar is not None else None,
            })
    return samples, rasters


def _nodata_to_nan(a: np.ndarray) -> np.ndarray:
    return np.where(a <= -9000.0, np.nan, a)


# ---------------------------------------------------------------- models
def _auc(score: np.ndarray, y: np.ndarray) -> float | None:
    pos, neg = y == 1, y == 0
    if not pos.any() or not neg.any():
        return None
    order = np.argsort(score, kind="mergesort")
    ranks = np.empty(len(score))
    ranks[order] = np.arange(1, len(score) + 1)
    return round(float((ranks[pos].sum() - pos.sum() * (pos.sum() + 1) / 2) / (pos.sum() * neg.sum())), 4)


def _p_at_10(score: np.ndarray, y: np.ndarray) -> float:
    k = max(1, int(0.1 * len(y)))
    return round(float(np.mean(y[np.argsort(score)[::-1][:k]])) * 100.0, 1)


def _train_mlp(X: np.ndarray, y: np.ndarray) -> tuple[CanalFillMLP, np.ndarray, np.ndarray]:
    torch.manual_seed(42)
    mean, std = X.mean(0), np.maximum(X.std(0), 1e-4)
    Xn = torch.from_numpy(np.clip((X - mean) / std, -6, 6).astype(np.float32))
    yt = torch.from_numpy(y)
    counts = np.maximum(np.bincount(y, minlength=3).astype(np.float32), 1.0)
    weights = torch.from_numpy(np.clip(counts.sum() / (3 * counts), 0.4, 6.0))
    model = CanalFillMLP(in_dim=X.shape[1])
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    bs = min(512, max(32, len(y) // 20))
    for _ in range(35):
        model.train()
        perm = torch.randperm(len(y))
        for s in range(0, len(y), bs):
            idx = perm[s:s + bs]
            if idx.numel() < 2:
                continue
            opt.zero_grad(set_to_none=True)
            F.cross_entropy(model(Xn[idx]), yt[idx], weight=weights).backward()
            opt.step()
    model.eval()
    return model, mean, std


def _mlp_score(model: CanalFillMLP, mean: np.ndarray, std: np.ndarray, X: np.ndarray) -> np.ndarray:
    with torch.no_grad():
        p = torch.softmax(model(torch.from_numpy(np.clip((X - mean) / std, -6, 6).astype(np.float32))), 1).numpy()
    return p[:, 1] + p[:, 2]


def _train_logistic(X: np.ndarray, yb: np.ndarray, l2: float = 1.0) -> tuple[np.ndarray, float, np.ndarray, np.ndarray]:
    mean, std = X.mean(0), np.maximum(X.std(0), 1e-4)
    Xs = (X - mean) / std
    w, b = np.zeros(X.shape[1]), 0.0
    for _ in range(300):  # gradient descent is enough for 8 features
        p = 1 / (1 + np.exp(-np.clip(Xs @ w + b, -30, 30)))
        w -= 0.5 * (Xs.T @ (p - yb) / len(yb) + l2 * w / len(yb))
        b -= 0.5 * float(np.mean(p - yb))
    return w, b, mean, std


def _platt_oof(score: np.ndarray, yb: np.ndarray, groups: np.ndarray) -> np.ndarray:
    """Platt-calibrate out-of-fold scores, fitting the calibration on other groups only."""
    out = np.full(len(score), np.nan)
    z = np.log(np.clip(score, 1e-6, 1 - 1e-6) / np.clip(1 - score, 1e-6, 1))
    for g in np.unique(groups):
        tr, te = (groups != g) & np.isfinite(z), groups == g
        a, b = 1.0, 0.0
        for _ in range(500):
            p = 1 / (1 + np.exp(-np.clip(a * z[tr] + b, -30, 30)))
            a -= 0.5 * float(np.mean((p - yb[tr]) * z[tr]))
            b -= 0.5 * float(np.mean(p - yb[tr]))
        out[te] = 1 / (1 + np.exp(-np.clip(a * z[te] + b, -30, 30)))
    return out


def _calibration_report(p: np.ndarray, yb: np.ndarray) -> dict[str, Any]:
    ok = np.isfinite(p)
    p, y = p[ok], yb[ok].astype(float)
    bins = []
    for lo, hi in [(0, .05), (.05, .1), (.1, .2), (.2, .4), (.4, .6), (.6, 1.01)]:
        m = (p >= lo) & (p < hi)
        if m.any():
            bins.append({"bin": f"{lo:.2f}-{min(hi, 1):.2f}", "n": int(m.sum()),
                         "mean_forecast": round(float(p[m].mean()), 3), "observed": round(float(y[m].mean()), 3)})
    return {"brier": round(float(np.mean((p - y) ** 2)), 4), "mean_forecast": round(float(p.mean()), 4),
            "observed_rate": round(float(y.mean()), 4), "reliability": bins}


def evaluate(samples: list[dict[str, Any]], splits: tuple = ("pilot", "year", "pair"), pair_folds: int = 10) -> dict[str, Any]:
    X = np.asarray([s["x"] for s in samples], dtype=np.float32)
    y = np.asarray([s["y"] for s in samples], dtype=np.int64)
    yb = (y > 0).astype(np.int64)
    regions = np.asarray([s["region"] for s in samples])
    pairs = np.asarray([s["pair"] for s in samples])
    years = np.asarray([s["after_year"] for s in samples])
    interval = np.asarray([s["interval_days"] or 0 for s in samples])
    fi = {n: i for i, n in enumerate(FEATURE_NAMES)}
    baselines = {
        "low_before_water_fraction": -X[:, fi["t_subpixel_water_fraction"]],
        "low_before_mndwi": -X[:, fi["t_mndwi"]],
        "low_jrc_occurrence": -X[:, fi["jrc_water_occurrence"]],
    }

    def run_split(groups: np.ndarray) -> dict[str, Any]:
        mlp = np.full(len(y), np.nan); logit = np.full(len(y), np.nan)
        folds = []
        for g in np.unique(groups):
            te, tr = groups == g, groups != g
            if len(np.unique(y[tr])) < 2 or yb[te].min() == yb[te].max():
                continue
            m, mu, sd = _train_mlp(X[tr], y[tr])
            mlp[te] = _mlp_score(m, mu, sd, X[te])
            w, b, lm, ls = _train_logistic(X[tr], yb[tr].astype(np.float64))
            logit[te] = (X[te] - lm) / ls @ w + b
            print(f"  fold {len(folds) + 1}: held out {str(g)[:70]}", flush=True)
            folds.append({"held_out": str(g), "n": int(te.sum()), "loss_rate": round(float(yb[te].mean()), 3),
                          "auc_mlp": _auc(mlp[te], yb[te]), "auc_low_water_fraction": _auc(baselines["low_before_water_fraction"][te], yb[te])})
        ok = ~np.isnan(mlp)
        out = {"folds": folds, "n_scored": int(ok.sum()), "pooled": {}}
        for name, score in {"mlp": mlp, "logistic": logit, **baselines}.items():
            out["pooled"][name] = {"auc": _auc(score[ok], yb[ok]), "precision_at_top10_pct": _p_at_10(score[ok], yb[ok])}
        out["pooled_base_rate_pct"] = round(float(yb[ok].mean()) * 100, 1) if ok.any() else None
        out["mlp_raw_calibration"] = _calibration_report(np.clip(mlp, 0, 1), yb)
        out["mlp_platt_calibration"] = _calibration_report(_platt_oof(np.clip(mlp, 0, 1), yb, groups), yb)
        return out

    res = {
        "samples": len(y),
        "class_counts": np.bincount(y, minlength=3).tolist(),
        "loss_rate_by_interval": {
            "short_le_30d": round(float(yb[interval <= 30].mean()), 4) if (interval <= 30).any() else None,
            "long_ge_180d": round(float(yb[interval >= LONG_INTERVAL_DAYS].mean()), 4) if (interval >= LONG_INTERVAL_DAYS).any() else None,
            "short_samples": int((interval <= 30).sum()), "long_samples": int((interval >= LONG_INTERVAL_DAYS).sum()),
        },
    }
    if "pilot" in splits:
        res["leave_one_pilot_out"] = run_split(regions)
    if "year" in splits:
        res["leave_one_year_out"] = run_split(years)
    if "pair" in splits:
        if pair_folds and pair_folds < len(np.unique(pairs)):
            # grouped K-fold: every scene pair is wholly in train or test, at a fraction of leave-one-out's cost
            uniq = np.unique(pairs)
            fold_of = dict(zip(uniq, np.random.default_rng(0).permutation(len(uniq)) % pair_folds))
            res["leave_one_scene_pair_out"] = run_split(np.asarray([f"pair-fold-{fold_of[p]}" for p in pairs]))
            res["leave_one_scene_pair_out"]["grouping"] = f"{pair_folds}-fold grouped by scene pair"
        else:
            res["leave_one_scene_pair_out"] = run_split(pairs)
    return res


def write(res: dict[str, Any], rasters: list[dict[str, Any]], labels: str = "rule") -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).isoformat()
    (OUT_DIR / "evaluation.json").write_text(
        json.dumps({"generated_at_utc": stamp, "labels": labels, "rasters": rasters, **res}, indent=1),
        encoding="utf-8",
    )
    used = [r for r in rasters if r["used"]]
    dup = sum(r["duplicate_of_earlier_pair"] for r in rasters)
    skipped = sum(1 for r in rasters if not r["used"] and not r["duplicate_of_earlier_pair"])
    label_desc = (
        "Labels require a confirming post-monsoon scene 270–500 days later (MNDWI < WATER_THRESHOLD), "
        "converting refilled pixels back to `remained` (seasonal drying), not field truth. "
        "Features are pre-change only. The target is persistent water loss in the canal corridor."
        if labels == "persistent"
        else "Labels are the app's threshold rules applied to the later scene (water loss with NDBI/BSI = fill, with NDVI = choking), "
             "not field truth. Features are pre-change only. The target is *any* rule-defined water loss in the canal corridor."
    )
    lines = [
        "# Canal-fill model evaluation", "",
        f"*Generated {stamp} by `scripts/evaluate_canal_fill.py` (`--labels {labels}`).*", "",
        label_desc, "",
        f"Saved canal analyses: {len(rasters)}; exact duplicate scene pairs removed: {dup}; older-format rasters skipped: {skipped}; rasters used: {len(used)}; samples: {res['samples']:,}.", "",
        "| Pilot | Before | After | Interval (days) | Loss share |", "|---|---|---|---:|---:|",
    ]
    for r in used:
        lines.append(f"| {r['region']} | {r['before']} | {r['after']} | {r['interval_days']} | {r['loss_share']:.1%} |")
    li = res["loss_rate_by_interval"]
    lines += ["", f"Rule-defined loss rate: {li['short_le_30d']} for pairs ≤ 30 days apart (n={li['short_samples']:,}), "
                  f"{li['long_ge_180d']} for pairs ≥ {LONG_INTERVAL_DAYS} days (n={li['long_samples']:,}).", ""]
    for split in [k for k in ("leave_one_pilot_out", "leave_one_year_out", "leave_one_scene_pair_out") if k in res]:
        s = res[split]
        lines += [f"## {split.replace('_', ' ').capitalize()}", "",
                  f"Scored samples: {s['n_scored']:,}; base loss rate {s['pooled_base_rate_pct']}%.", "",
                  "| Model | ROC-AUC | Precision @ top 10% |", "|---|---:|---:|"]
        for name, m in s["pooled"].items():
            lines.append(f"| {name} | {m['auc']} | {m['precision_at_top10_pct']}% |")
        cp = s.get("mlp_platt_calibration") or {}
        if cp:
            lines.append(
                f"\nPlatt calibration: Brier `{cp.get('brier')}`, mean forecast `{cp.get('mean_forecast')}` vs observed `{cp.get('observed_rate')}`."
            )
        lines.append("")
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    import argparse
    global REPORT_MD, OUT_DIR
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--min-interval-days", type=int, default=0,
                    help="Only use scene pairs at least this far apart (e.g. 270 for year-scale pairs).")
    ap.add_argument("--labels", choices=("rule", "persistent"), default="rule",
                    help="Target labels: rule (default) or persistent (2-season post-monsoon confirmation).")
    ap.add_argument("--splits", default="pilot,year,pair", help="Comma list of pilot, year, pair.")
    ap.add_argument("--with-sar", action="store_true",
                    help="Add Sentinel-1 VV/VH at the earlier date and compare with/without on the same samples.")
    ap.add_argument("--tag", default="", help="Suffix for output names.")
    ap.add_argument("--pair-folds", type=int, default=10,
                    help="Scene-pair split as K folds grouped by pair (0 = true leave-one-pair-out).")
    args = ap.parse_args()
    suffix = (f"-min{args.min_interval_days}d" if args.min_interval_days else "") + (f"-{args.tag}" if args.tag else "")
    if suffix:
        REPORT_MD = REPORT_MD.with_name(f"canal-fill-evaluation{suffix}.md")
        OUT_DIR = OUT_DIR / suffix.strip("-")
    samples, rasters = extract(args.min_interval_days, with_sar=args.with_sar, labels=args.labels)
    if not samples:
        raise SystemExit("No usable canal rasters found.")
    splits = tuple(x.strip() for x in args.splits.split(",") if x.strip())
    if args.with_sar:
        samples = [s for s in samples if s["sar"] is not None and all(np.isfinite(s["sar"]))]
        print(f"samples with Sentinel-1 at the earlier date: {len(samples):,}", flush=True)
        base = evaluate(samples, splits, args.pair_folds)
        for s_ in samples:
            s_["x"] = s_["x"] + s_["sar"]
        sar_res = evaluate(samples, splits, args.pair_folds)
        res = {**base, "with_sar": {k: sar_res[k] for k in sar_res if k.startswith("leave_")}}
    else:
        res = evaluate(samples, splits, args.pair_folds)
    write(res, rasters, labels=args.labels)
    print(json.dumps({k: res[k] for k in ("samples", "class_counts", "loss_rate_by_interval")}, indent=1))
    for split in [k for k in ("leave_one_pilot_out", "leave_one_year_out", "leave_one_scene_pair_out") if k in res]:
        print(split, json.dumps(res[split]["pooled"]), res[split]["pooled_base_rate_pct"])
        cr, cp = res[split]["mlp_raw_calibration"], res[split]["mlp_platt_calibration"]
        print("   calibration raw", {k: cr[k] for k in ("brier", "mean_forecast", "observed_rate")},
              "platt", {k: cp[k] for k in ("brier", "mean_forecast", "observed_rate")})
        if "with_sar" in res and split in res["with_sar"]:
            print("   + SAR mlp", json.dumps(res["with_sar"][split]["pooled"]["mlp"]),
                  "logistic", json.dumps(res["with_sar"][split]["pooled"]["logistic"]))


if __name__ == "__main__":
    main()
