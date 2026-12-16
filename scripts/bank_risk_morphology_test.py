"""Do pure-NumPy/SciPy braid-morphology features improve Bank-Risk v3?

Tests 5 strictly causal physical features computed directly on the yearly issue-year
(and issue-2 yr) water masks already cached on disk (0 downloads, 0 RivGraph/GDAL):
  1. bank_curvature       signed outer-bend concavity over +/-1000 m along-bank (+ = outer bend)
  2. log1p_bar_dist_m     distance to nearest offshore bar/char (>=90 m land run within 3 km)
  3. bar_growth_2yr       annual expansion of offshore bar fraction in [0..1500 m x +/-750 m]
  4. near_water_frac      open-water exposure in [0..300 m offshore x +/-500 m along-bank]
  5. thread_impingement   upstream-to-local channel narrowing (chan_w(row-1km) - chan_w(row)) / 1km

Evaluated strictly out-of-sample vs. Bank-Risk v3 across all 18 reaches (5,832 cases):
  - Main rivers (17 reaches, Jamuna/Padma/Meghna): Leave-One-Reach-Out (LORO) + Leave-One-Year-Out (LOYO)
  - Teesta (teesta_dalia): Leave-One-Block-Out (LOBO, 2 km blocks) + LOYO
  - Single-feature ablations, all-morphology logistic (C=1.0), and regularized HistGradientBoosting.
  - Paired reach-bootstrap 95% CI of Brier(v3+morph) - Brier(v3).

Outputs .data/research/bank_morphology/summary.json.
"""
from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402

CASES_PATH = settings.DATA_DIR / "research" / "bank_bands" / "extend_cases.json"
OUT_DIR = settings.DATA_DIR / "research" / "bank_morphology"
RIVERS = ("jamuna", "meghna", "padma")
MORPH_FEATURES = [
    "bank_curvature",
    "log1p_bar_dist_m",
    "has_near_bar_600m",
    "bar_growth_2yr",
    "near_water_frac",
    "thread_impingement",
]


def _load_reach_masks(reach: str, root: Path, transpose: bool) -> tuple[dict[int, np.ndarray], float]:
    scenes = dict(bjl.read_scenes(root, reach))
    masks: dict[int, np.ndarray] = {}
    px = 10.0
    for yr, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            masks[yr] = src.read(1).T.copy() if transpose else src.read(1)
            px = float(src.transform.a)
    return masks, px


def _find_edge_near(mask: np.ndarray, row: int, ref_col: int, d: int, px: float) -> float | None:
    """Find local water->land edge column near ref_col along row (within +/-800 m)."""
    h, w = mask.shape
    if not (0 <= row < h):
        return None
    half_px = int(round(800.0 / px))
    # Search from offshore (+d) toward land (-d) around ref_col
    offsets = np.arange(-half_px, half_px + 1)
    # Build ordered index stepping landward: from ref_col + d*half_px to ref_col - d*half_px
    cols = ref_col + d * (-offsets)  # offsets=-half_px -> offshore; +half_px -> landward
    ok = (cols >= 0) & (cols < w)
    if ok.sum() < 10:
        return None
    cols = cols[ok]
    codes = mask[row, cols]
    # Must be predominantly observed
    if float(np.mean((codes == 1) | (codes == 2))) < 0.7:
        return None
    is_w = codes == 2
    min_land_px = max(2, int(round(100.0 / px)))
    # Find transition from water to sustained land
    best = None
    i = 1
    while i < len(is_w):
        if is_w[i - 1] and not is_w[i]:
            j = i
            while j < len(is_w) and not is_w[j]:
                j += 1
            if (j - i) >= min_land_px:
                best = 0.5 * (cols[i - 1] + cols[i])
                break
            i = j
        else:
            i += 1
    return float(best) if best is not None else None


def _offshore_bar_distance(mask: np.ndarray, row: int, bank_col: int, d: int, px: float, max_m: float = 3000.0) -> float:
    """Distance (m) from bank_col stepping offshore (+d) to first >=90 m bar/char."""
    h, w = mask.shape
    max_steps = int(round(max_m / px))
    min_bar_px = max(2, int(round(90.0 / px)))
    rows = [r for r in (row - 1, row, row + 1) if 0 <= r < h]
    if not rows:
        return max_m
    steps = np.arange(1, max_steps + 1)
    cols = bank_col + d * steps
    inb = (cols >= 0) & (cols < w)
    if not inb.any():
        return max_m
    cols = cols[inb]
    steps = steps[inb]
    # Majority land across 3-row strip prevents 1-px noise from triggering false bar
    sub = mask[rows][:, cols]
    is_land = np.mean(sub == 1, axis=0) >= 0.5
    run = 0
    for idx, flag in enumerate(is_land):
        if flag:
            run += 1
            if run >= min_bar_px:
                return float(steps[idx - min_bar_px + 1] * px)
        else:
            run = 0
    return max_m


def compute_case_morphology(
    case: dict[str, Any],
    masks: dict[int, np.ndarray],
    px: float,
) -> dict[str, float]:
    issue = int(case["issue"])
    m_now = masks[issue]
    h, w = m_now.shape
    row = int(case["row"])
    d = int(case["d"])
    bank_col = int(round(float(case["water_col"]) - d * float(case["last_m"]) / px))
    bank_col = max(0, min(w - 1, bank_col))

    # 1. Local bank curvature over +/-1000 m along-bank (+ = concave outer bend into land)
    r_curv = max(2, int(round(1000.0 / px)))
    e_up = _find_edge_near(m_now, row - r_curv, bank_col, d, px)
    e_dn = _find_edge_near(m_now, row + r_curv, bank_col, d, px)
    e_c = _find_edge_near(m_now, row, bank_col, d, px)
    if e_up is not None and e_dn is not None and e_c is not None:
        # Landward shift = -d * (col - bank_col)
        off_up = -d * (e_up - bank_col) * px
        off_dn = -d * (e_dn - bank_col) * px
        off_c = -d * (e_c - bank_col) * px
        curv = float(np.clip((off_c - 0.5 * (off_up + off_dn)) / 1000.0, -1.5, 1.5))
    else:
        curv = 0.0

    # 2. Offshore bar/char distance
    bar_dist_m = _offshore_bar_distance(m_now, row, bank_col, d, px, max_m=3000.0)
    has_near_bar = 1.0 if bar_dist_m <= 600.0 else 0.0

    # 3. 2-year offshore bar expansion in [0..1500 m offshore x +/-750 m along-bank]
    r_y = max(1, int(round(750.0 / px)))
    r_x = max(1, int(round(1500.0 / px)))
    y0, y1 = max(0, row - r_y), min(h, row + r_y + 1)
    c_a, c_b = bank_col, bank_col + d * r_x
    x0, x1 = max(0, min(c_a, c_b)), min(w, max(c_a, c_b) + 1)
    prev_yr = issue - 2 if (issue - 2) in masks else (issue - 1 if (issue - 1) in masks else None)
    bar_growth = 0.0
    if prev_yr is not None and x1 > x0 and y1 > y0:
        sub_now = m_now[y0:y1, x0:x1]
        sub_prev = masks[prev_yr][y0:y1, x0:x1]
        obs_now = (sub_now == 1) | (sub_now == 2)
        obs_prev = (sub_prev == 1) | (sub_prev == 2)
        if float(np.mean(obs_now)) >= 0.5 and float(np.mean(obs_prev)) >= 0.5:
            frac_now = float(np.mean(sub_now[obs_now] == 1))
            frac_prev = float(np.mean(sub_prev[obs_prev] == 1))
            bar_growth = float(np.clip((frac_now - frac_prev) / max(1, issue - prev_yr), -0.5, 0.5))

    # 4. Near-bank open water fraction in [0..300 m offshore x +/-500 m along-bank]
    nw_y = max(1, int(round(500.0 / px)))
    nw_x = max(1, int(round(300.0 / px)))
    ny0, ny1 = max(0, row - nw_y), min(h, row + nw_y + 1)
    nc_a, nc_b = bank_col, bank_col + d * nw_x
    nx0, nx1 = max(0, min(nc_a, nc_b)), min(w, max(nc_a, nc_b) + 1)
    near_water = 0.5
    if nx1 > nx0 and ny1 > ny0:
        sub_nw = m_now[ny0:ny1, nx0:nx1]
        obs_nw = (sub_nw == 1) | (sub_nw == 2)
        if float(np.mean(obs_nw)) >= 0.3:
            near_water = float(np.mean(sub_nw[obs_nw] == 2))

    # 5. Upstream-to-local channel squeezing (upstream row - 1000 m)
    r_up = row - r_curv
    if 0 <= r_up < h:
        e_u = _find_edge_near(m_now, r_up, bank_col, d, px)
        bcol_up = int(round(e_u)) if e_u is not None else bank_col
        w_up = _offshore_bar_distance(m_now, r_up, bcol_up, d, px, max_m=3000.0)
        impinge = float(np.clip((w_up - bar_dist_m) / 1000.0, -2.5, 2.5))
    else:
        impinge = 0.0

    return {
        "bank_curvature": curv,
        "log1p_bar_dist_m": math.log1p(bar_dist_m),
        "has_near_bar_600m": has_near_bar,
        "bar_growth_2yr": bar_growth,
        "near_water_frac": near_water,
        "thread_impingement": impinge,
    }


def X_v3(cases: list[dict[str, Any]], dummies: bool = True) -> np.ndarray:
    m3 = np.log1p(np.array([max(0.0, c["max3_m"] or 0.0) for c in cases]))
    up = np.clip(np.array([c["unet_p"] for c in cases]), 1e-3, 1.0 - 1e-3)
    rate = np.array([c["own_rate"] for c in cases])
    cols = [
        m3,
        np.log(up / (1.0 - up)),
        np.sign(rate) * np.log1p(np.abs(rate)),
        np.log1p(np.array([c["mean_abs_move_m"] for c in cases])),
    ]
    if dummies:
        cols += [np.array([c["group"] == g for c in cases], float) for g in RIVERS[1:]]
    cols += [
        np.array([c["braided"] for c in cases], float),
        np.array([c["kind"] == "char" for c in cases], float),
        np.log1p(np.array([c["recent_span_m"] for c in cases])),
    ]
    return np.column_stack(cols)


def X_morph(cases: list[dict[str, Any]], cols: list[str] | None = None) -> np.ndarray:
    use = cols or MORPH_FEATURES
    return np.array([[c[k] for k in use] for c in cases], dtype=np.float64)


def oof_logistic(X: np.ndarray, y: np.ndarray, groups: np.ndarray, scale: bool = False) -> np.ndarray:
    p = np.zeros(len(y), dtype=np.float64)
    for g in sorted(set(groups)):
        te = groups == g
        tr = ~te
        if len(set(y[tr].tolist())) < 2:
            p[te] = float(y[tr].mean())
            continue
        Xtr, Xte = X[tr], X[te]
        if scale:
            sc = StandardScaler()
            Xtr = sc.fit_transform(Xtr)
            Xte = sc.transform(Xte)
        p[te] = LogisticRegression(C=1.0, max_iter=3000).fit(Xtr, y[tr]).predict_proba(Xte)[:, 1]
    return p


def oof_gbdt(X: np.ndarray, y: np.ndarray, groups: np.ndarray) -> np.ndarray:
    p = np.zeros(len(y), dtype=np.float64)
    for g in sorted(set(groups)):
        te = groups == g
        tr = ~te
        if len(set(y[tr].tolist())) < 2:
            p[te] = float(y[tr].mean())
            continue
        clf = HistGradientBoostingClassifier(
            max_depth=3,
            max_iter=120,
            learning_rate=0.05,
            min_samples_leaf=80,
            l2_regularization=2.0,
            random_state=42,
        )
        p[te] = clf.fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
    return p


def score_metrics(p: np.ndarray, y: np.ndarray) -> dict[str, Any]:
    out: dict[str, Any] = {
        "n": int(len(y)),
        "obs_pct": round(100.0 * float(y.mean()), 1),
        "pred_pct": round(100.0 * float(p.mean()), 1),
        "brier": round(float(np.mean((p - y) ** 2)), 4),
    }
    if len(set(y.tolist())) > 1:
        out["auc"] = round(float(roc_auc_score(y, p)), 4)
    return out


def paired_brier_ci(pa: np.ndarray, pb: np.ndarray, y: np.ndarray, groups: np.ndarray, n: int = 2000, seed: int = 0) -> list[float]:
    rng = np.random.default_rng(seed)
    ug = np.array(sorted(set(groups)))
    idx = {g: np.flatnonzero(groups == g) for g in ug}
    diffs = []
    for _ in range(n):
        ii = np.concatenate([idx[g] for g in rng.choice(ug, ug.size)])
        diffs.append(float(np.mean((pb[ii] - y[ii]) ** 2) - np.mean((pa[ii] - y[ii]) ** 2)))
    return [round(float(np.percentile(diffs, 2.5)), 4), round(float(np.percentile(diffs, 97.5)), 4)]


def main() -> None:
    cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    reach_meta = {r: (root, bool(brm.SITES.get(r, {}).get("transpose"))) for r, root, _, _ in bbc.REACHES}

    by_reach: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in cases:
        by_reach[c["reach"]].append(c)

    print(f"Loaded {len(cases)} cases across {len(by_reach)} reaches. Extracting morphology...", flush=True)
    for reach, rcases in sorted(by_reach.items()):
        root, trans = reach_meta[reach]
        masks, px = _load_reach_masks(reach, root, trans)
        for c in rcases:
            c.update(compute_case_morphology(c, masks, px))
    print("Morphology extraction complete.", flush=True)

    main_c = [c for c in cases if c["group"] in RIVERS]
    y_main = np.array([c["retreat_gt50"] for c in main_c], float)
    reaches = np.array([c["reach"] for c in main_c])
    years = np.array([c["target"] for c in main_c])
    kinds = np.array(["char" if c["kind"] == "char" else "braided" if c["braided"] else "bank" for c in main_c])
    rivers = np.array([c["group"] for c in main_c])

    X3 = X_v3(main_c, dummies=True)
    Xm = X_morph(main_c)
    X3m = np.hstack([X3, Xm])

    # Single-feature univariate AUCs on main_c
    univariate = {}
    for idx_f, fname in enumerate(MORPH_FEATURES):
        v = Xm[:, idx_f]
        auc = float(roc_auc_score(y_main, v))
        corr_r = float(np.corrcoef(v, y_main)[0, 1])
        univariate[fname] = {
            "raw_auc": round(auc, 4),
            "corr_with_retreat": round(corr_r, 4),
            "mean_retreat": round(float(v[y_main == 1].mean()), 4),
            "mean_stable": round(float(v[y_main == 0].mean()), 4),
        }

    # LORO + LOYO evaluations
    loro_v3 = oof_logistic(X3, y_main, reaches)
    loro_v3m = oof_logistic(X3m, y_main, reaches, scale=True)
    loro_v3_scaled = oof_logistic(X3, y_main, reaches, scale=True)
    loro_gb_v3 = oof_gbdt(X3, y_main, reaches)
    loro_gb_v3m = oof_gbdt(X3m, y_main, reaches)

    loyo_v3 = oof_logistic(X3, y_main, years)
    loyo_v3m = oof_logistic(X3m, y_main, years, scale=True)
    loyo_gb_v3 = oof_gbdt(X3, y_main, years)
    loyo_gb_v3m = oof_gbdt(X3m, y_main, years)

    single_ablations = {}
    for fname in MORPH_FEATURES:
        Xf = np.hstack([X3, X_morph(main_c, [fname])])
        pf_r = oof_logistic(Xf, y_main, reaches, scale=True)
        pf_y = oof_logistic(Xf, y_main, years, scale=True)
        single_ablations[fname] = {
            "loro": score_metrics(pf_r, y_main),
            "loyo": score_metrics(pf_y, y_main),
            "loro_brier_ci95_vs_v3": paired_brier_ci(loro_v3_scaled, pf_r, y_main, reaches),
        }

    # Teesta LOBO + LOYO
    tc = [c for c in cases if c["group"] == "teesta"]
    yt = np.array([c["retreat_gt50"] for c in tc], float)
    Xt3 = X_v3(tc, dummies=False)
    Xtm = np.hstack([Xt3, X_morph(tc)])
    tblocks = np.array([c["block"] for c in tc])
    tyears = np.array([c["target"] for c in tc])
    tl_v3 = oof_logistic(Xt3, yt, tblocks)
    tl_v3m = oof_logistic(Xtm, yt, tblocks, scale=True)
    ty_v3 = oof_logistic(Xt3, yt, tyears)
    ty_v3m = oof_logistic(Xtm, yt, tyears, scale=True)

    summary: dict[str, Any] = {
        "cases_total": len(cases),
        "main_cases": len(main_c),
        "teesta_cases": len(tc),
        "univariate": univariate,
        "loro": {
            "v3_unscaled": score_metrics(loro_v3, y_main),
            "v3_scaled": score_metrics(loro_v3_scaled, y_main),
            "v3_plus_morph": score_metrics(loro_v3m, y_main),
            "brier_diff_ci95_vs_v3_scaled": paired_brier_ci(loro_v3_scaled, loro_v3m, y_main, reaches),
            "gbdt_v3": score_metrics(loro_gb_v3, y_main),
            "gbdt_v3_plus_morph": score_metrics(loro_gb_v3m, y_main),
        },
        "loyo": {
            "v3_unscaled": score_metrics(loyo_v3, y_main),
            "v3_plus_morph": score_metrics(loyo_v3m, y_main),
            "brier_diff_ci95_vs_v3": paired_brier_ci(loyo_v3, loyo_v3m, y_main, years),
            "gbdt_v3": score_metrics(loyo_gb_v3, y_main),
            "gbdt_v3_plus_morph": score_metrics(loyo_gb_v3m, y_main),
        },
        "single_feature_ablations": single_ablations,
        "by_kind_loro": {
            k: {"v3": score_metrics(loro_v3_scaled[kinds == k], y_main[kinds == k]),
                "v3_plus_morph": score_metrics(loro_v3m[kinds == k], y_main[kinds == k])}
            for k in ("bank", "braided", "char") if (kinds == k).any()
        },
        "by_river_loro": {
            rv: {"v3": score_metrics(loro_v3_scaled[rivers == rv], y_main[rivers == rv]),
                 "v3_plus_morph": score_metrics(loro_v3m[rivers == rv], y_main[rivers == rv])}
            for rv in RIVERS if (rivers == rv).any()
        },
        "teesta": {
            "lobo_v3": score_metrics(tl_v3, yt),
            "lobo_v3_plus_morph": score_metrics(tl_v3m, yt),
            "loyo_v3": score_metrics(ty_v3, yt),
            "loyo_v3_plus_morph": score_metrics(ty_v3m, yt),
        },
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    print("\n=== Univariate Signal (Main Rivers, n=5688) ===")
    for k, u in univariate.items():
        print(f"  {k:20s}: raw_auc={u['raw_auc']:.4f} corr={u['corr_with_retreat']:+.4f} (retreat={u['mean_retreat']:.3f} vs stable={u['mean_stable']:.3f})")
    print("\n=== LORO (17 Main Reaches) ===")
    for k in ("v3_unscaled", "v3_scaled", "v3_plus_morph", "gbdt_v3", "gbdt_v3_plus_morph"):
        print(f"  {k:20s}: {summary['loro'][k]}")
    print("  95% CI Brier(v3+morph - v3):", summary["loro"]["brier_diff_ci95_vs_v3_scaled"])
    print("\n=== LOYO (12 Target Years) ===")
    for k in ("v3_unscaled", "v3_plus_morph", "gbdt_v3", "gbdt_v3_plus_morph"):
        print(f"  {k:20s}: {summary['loyo'][k]}")
    print("  95% CI Brier(v3+morph - v3):", summary["loyo"]["brier_diff_ci95_vs_v3"])
    print("\n=== By Kind (LORO) ===")
    for k, v in summary["by_kind_loro"].items():
        print(f"  {k:8s}: v3 AUC={v['v3'].get('auc')} Brier={v['v3']['brier']} -> +morph AUC={v['v3_plus_morph'].get('auc')} Brier={v['v3_plus_morph']['brier']}")
    print("\n=== Teesta ===")
    print(" ", summary["teesta"])


if __name__ == "__main__":
    main()
