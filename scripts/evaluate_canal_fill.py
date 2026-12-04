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
from train_canal_fill_ml import FEATURE_NAMES, CanalFillMLP, _corridor_mask_for_raster  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "canal_fill_eval"
REPORT_MD = ROOT / "docs" / "guides" / "canal-fill-evaluation.md"
MAX_PER_RASTER = 4000
LONG_INTERVAL_DAYS = 180


def _scene_date(item_id: str) -> date | None:
    m = re.search(r"_(\d{8})T", item_id or "")
    return datetime.strptime(m.group(1), "%Y%m%d").date() if m else None


def extract(min_interval_days: int = 0) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    regions = [rid for rid, reg in settings.REGIONS.items() if reg.get("module") == "canalwatch"]
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(
            select(analyses).where(analyses.c.region_id.in_(regions)).order_by(analyses.c.created_at.asc())).all()]

    density: dict[str, float] = {}
    for rid in regions:
        bbox = settings.REGIONS[rid]["bbox"]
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
            rd = lambda n: src.read(bidx[n], masked=False).astype(np.float32)  # noqa: E731
            bm, am, andbi, absi, andvi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("after_bsi"), rd("after_ndvi")
            bsp, dndbi, brmse = rd("before_subpixel_water_fraction"), rd("subpixel_ndbi_change"), rd("before_subpixel_unmixing_residual_rmse")
            vmask, wloss = rd("valid_pair_mask") > 0.5, rd("water_loss") > 0.5
            h, w = src.height, src.width
            jrc = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
            corr, core = _corridor_mask_for_raster(settings.REGIONS[key[0]]["bbox"], (h, w), src.crs, src.transform)
        bndbi = np.where(np.isfinite(andbi) & np.isfinite(dndbi), andbi - dndbi, np.nan)
        valid = (vmask & corr & np.isfinite(bm) & np.isfinite(am) & np.isfinite(bndbi) & np.isfinite(bsp)
                 & np.isfinite(brmse) & ((bm >= 0.0) | (bsp >= 0.35)))
        if int(valid.sum()) < 30:
            continue
        is_bare = wloss & ((andbi >= 0.0) | (absi >= 0.05))
        is_veg = wloss & ~is_bare & (andvi >= 0.25)
        label = np.full((h, w), -1, dtype=np.int64)
        label[valid & ~wloss & (am >= 0.02)] = 0
        label[valid & is_bare] = 1
        label[valid & is_veg] = 2
        rr, cc = np.where(label >= 0)
        if rr.size > MAX_PER_RASTER:
            pick = rng.choice(rr.size, size=MAX_PER_RASTER, replace=False)
            rr, cc = rr[pick], cc[pick]
        dry = 1.0 if a_date and a_date.month in (11, 12, 1, 2, 3, 4) else 0.0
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
            })
    return samples, rasters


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


def evaluate(samples: list[dict[str, Any]]) -> dict[str, Any]:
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
        return out

    res = {
        "samples": len(y),
        "class_counts": np.bincount(y, minlength=3).tolist(),
        "loss_rate_by_interval": {
            "short_le_30d": round(float(yb[interval <= 30].mean()), 4) if (interval <= 30).any() else None,
            "long_ge_180d": round(float(yb[interval >= LONG_INTERVAL_DAYS].mean()), 4) if (interval >= LONG_INTERVAL_DAYS).any() else None,
            "short_samples": int((interval <= 30).sum()), "long_samples": int((interval >= LONG_INTERVAL_DAYS).sum()),
        },
        "leave_one_pilot_out": run_split(regions),
        "leave_one_year_out": run_split(years),
    }
    res["leave_one_scene_pair_out"] = run_split(pairs)
    return res


def write(res: dict[str, Any], rasters: list[dict[str, Any]]) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).isoformat()
    (OUT_DIR / "evaluation.json").write_text(json.dumps({"generated_at_utc": stamp, "rasters": rasters, **res}, indent=1),
                                             encoding="utf-8")
    used = [r for r in rasters if r["used"]]
    dup = sum(r["duplicate_of_earlier_pair"] for r in rasters)
    skipped = sum(1 for r in rasters if not r["used"] and not r["duplicate_of_earlier_pair"])
    lines = [
        "# Canal-fill model evaluation", "",
        f"*Generated {stamp} by `scripts/evaluate_canal_fill.py`.*", "",
        "Labels are the app's threshold rules applied to the later scene (water loss with NDBI/BSI = fill, with NDVI = choking), "
        "not field truth. Features are pre-change only. The target is *any* rule-defined water loss in the canal corridor.", "",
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
        lines.append("")
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    import argparse
    global REPORT_MD, OUT_DIR
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--min-interval-days", type=int, default=0,
                    help="Only use scene pairs at least this far apart (e.g. 270 for year-scale pairs).")
    args = ap.parse_args()
    if args.min_interval_days:
        REPORT_MD = REPORT_MD.with_name(f"canal-fill-evaluation-min{args.min_interval_days}d.md")
        OUT_DIR = OUT_DIR / f"min{args.min_interval_days}d"
    samples, rasters = extract(args.min_interval_days)
    if not samples:
        raise SystemExit("No usable canal rasters found.")
    res = evaluate(samples)
    write(res, rasters)
    print(json.dumps({k: res[k] for k in ("samples", "class_counts", "loss_rate_by_interval")}, indent=1))
    for split in [k for k in ("leave_one_pilot_out", "leave_one_year_out", "leave_one_scene_pair_out") if k in res]:
        print(split, json.dumps(res[split]["pooled"]), res[split]["pooled_base_rate_pct"])


if __name__ == "__main__":
    main()
