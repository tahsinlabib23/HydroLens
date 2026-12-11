"""Close the bank-risk score's gaps: braided banks, chars, the Teesta and Rajshahi, then refit.

The first score (bank_risk_score.py) was fitted only on west-facing banks with exactly one clear edge, so the map
left out braided banks (several edges), never scored chars, had no Teesta score and under-predicted at Rajshahi.

Here cases are built the way the map draws its transects, on every reach (16 + Rajshahi + Teesta):
  outer   corridor outer banks every 250 m, both sides (the map's own transects)
  char    both edges of every char wider than 300 m inside the corridor (transect stays in its half of the char)
Each transect is measured every year with the "outer" rule: tiny water gaps (<= 50 m, ponds and ditches) are
ignored and the landmost water-to-land edge with at least 150 m of land behind it is the bank. A case is "braided"
when the strict one-edge rule fails on the issue-year mask (known when the forecast is made). When the target year is water along the whole
transect (bank or char gone), the bank is put at the transect's end (the strict rule dropped these, the largest
retreats). Targets 2015-2026 only, so the U-Net (trained on targets <= 2014) is time-held-out.

Compared, each leave-one-reach-out (Teesta: leave-one-block-out, it is a single reach):
  base_rate   share of >50 m retreats in the training folds, per kind (bank / braided / char) and river
  v1          the deployed logistic unchanged
  v2          same features + is_braided + is_char, refitted with Rajshahi and the new kinds
Teesta gets its own logistic (same features, no river dummies) only if it beats its base rate held-out.

Writes .data/research/bank_bands/extend_cases.json, extend_summary.json, risk_model_v2.json.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform
import torch
from scipy import ndimage
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import bank_forecast as bf, bank_shift, settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402
import jamunet_deep_test as jdt  # noqa: E402
import jamunet_pilot as jp  # noqa: E402
import jamunet_stage2 as js  # noqa: E402

OUT = bbc.OUT
MODEL = settings.DATA_DIR / "research" / "jamunet_scaleup" / "unet_deep_scaled.pt"
SPACING_M, WATER_M, LAND_M = 250.0, 200.0, 450.0
MIN_CHAR_M, MAX_GAP_M, MIN_LAND_RUN_M = 300.0, 50.0, 150.0
HISTORY_YEARS, FIRST_TARGET, STRIP_M = 15, 2015, 100.0
SEED = {"padma_rajshahi": 2013}   # 2012 is SLC-off striped there
RIVERS = ("jamuna", "meghna", "padma")


def outer_edge(codes: np.ndarray, distances: np.ndarray) -> tuple[str, float | None]:
    """Landmost water->land edge with >= 150 m of land behind it; water runs <= 50 m inside land are ignored."""
    if codes.size == 0 or codes[0] != 2:
        return "water_not_at_start", None
    if not np.isin(codes, (1, 2)).all():
        return "unobserved", None
    w = codes == 2
    px = float(distances[1] - distances[0]) if distances.size > 1 else 10.0
    lab, n = ndimage.label(w)
    for k in range(1, n + 1):
        idx = np.flatnonzero(lab == k)
        if idx[0] > 0 and idx[-1] < w.size - 1 and (idx.size * px) <= MAX_GAP_M:
            w[idx] = False                                  # pond / ditch inside land
    if w.all():
        return "water_spans_transect", None
    best = None
    i = 1
    while i < w.size:
        if w[i - 1] and not w[i]:
            j = i
            while j < w.size and not w[j]:
                j += 1
            if (j - i) * px >= MIN_LAND_RUN_M:
                best = (distances[i - 1] + distances[i]) / 2
            i = j
        else:
            i += 1
    return ("measured", float(best)) if best is not None else ("edge_not_found", None)


def corridor(mask: np.ndarray, px: float) -> np.ndarray:
    water = mask == 2
    it = max(1, int(round(200.0 / px)))
    closed = ndimage.binary_fill_holes(ndimage.binary_closing(water, iterations=it))
    lab, n = ndimage.label(closed)
    if n == 0:
        return closed
    sizes = ndimage.sum(closed, lab, index=np.arange(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))


def seed_lines(mask: np.ndarray, px: float) -> list[dict]:
    """Transects (row, water_col, direction, n) for outer banks and char edges in the seed-year mask.
    direction d: +1 = water lies to the right (column index decreases toward land)."""
    corr = corridor(mask, px)
    H, W = mask.shape
    step = max(1, int(round(SPACING_M / px)))
    n_w = int(math.ceil(WATER_M / px))
    n_bank = n_w + int(math.ceil(LAND_M / px))
    lines = []
    for row in range(step // 2, H, step):
        cols = np.flatnonzero(corr[row])
        if cols.size == 0:
            continue
        for kind_side, edge, d in (("west", int(cols[0]), 1), ("east", int(cols[-1]), -1)):
            if 2 < edge < W - 3:
                lines.append({"kind": "bank", "side": kind_side, "row": row, "water_col": edge + d * (n_w - 1),
                              "d": d, "n": n_bank})
        # chars: land runs inside the corridor with water on both sides
        prof = mask[row]
        inside = corr[row]
        c = int(cols[0])
        while c <= cols[-1]:
            if prof[c] == 1 and inside[c] and c > 0 and prof[c - 1] == 2:
                e = c
                while e < W and prof[e] == 1:
                    e += 1
                width = (e - c) * px
                if e < W and prof[e] == 2 and width >= MIN_CHAR_M:
                    n_land = int(math.ceil(min(LAND_M, width / 2) / px))
                    # west edge of the char: water on the left, land to the right
                    lines.append({"kind": "char", "side": "char_w", "row": row, "water_col": c - n_w, "d": -1,
                                  "n": n_w + n_land})
                    lines.append({"kind": "char", "side": "char_e", "row": row, "water_col": e - 1 + n_w, "d": 1,
                                  "n": n_w + n_land})
                c = e
            else:
                c += 1
    return lines


def profile(mask: np.ndarray, ln: dict) -> np.ndarray:
    idx = ln["water_col"] - ln["d"] * np.arange(ln["n"])
    ok = (idx >= 0) & (idx < mask.shape[1])
    codes = np.zeros(ln["n"], dtype=np.uint8)
    codes[ok] = mask[ln["row"], idx[ok]]
    return codes


def collect(site: str, root: Path, river: str) -> list[dict]:
    transpose = bool(brm.SITES.get(site, {}).get("transpose"))
    scenes = dict(bjl.read_scenes(root, site))
    masks, px = {}, None
    for yr, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            masks[yr] = src.read(1).T.copy() if transpose else src.read(1)
            px = src.transform.a
    seed = SEED.get(site, bjl.WINDOWS[-1][0])
    if seed not in masks:
        return []
    lines = seed_lines(masks[seed], px)
    with rasterio.open(scenes[seed].path) as src:
        tf, crs = src.transform, src.crs

    def lonlat(ln: dict, pos_m: float, px: float) -> list[float]:
        col = ln["water_col"] - ln["d"] * pos_m / px
        r, c = (col, ln["row"]) if transpose else (ln["row"], col)
        x, yy = rasterio.transform.xy(tf, r, c)
        lo, la = warp_transform(crs, "EPSG:4326", [x], [yy])
        return [round(lo[0], 6), round(la[0], 6)]

    rows = []
    for li, ln in enumerate(lines):
        dist = np.arange(ln["n"], dtype=float) * px
        L = float(dist[-1])
        pos, strict_ok, gone = {}, {}, set()
        for yr in sorted(masks):
            if yr < seed - HISTORY_YEARS:
                continue
            codes = profile(masks[yr], ln)
            st, v = outer_edge(codes, dist)
            s_st, _ = bank_shift._edge_position(codes, dist, water_codes=(2,), observed_codes=(1, 2))
            strict_ok[yr] = s_st == "measured"
            if v is not None:
                pos[yr] = v
            elif st == "water_spans_transect":
                gone.add(yr)
        for target in range(max(FIRST_TARGET, seed + 1), max(masks) + 1):
            issue = target - 1
            if issue not in pos or (target not in pos and target not in gone):
                continue
            hist = [yr for yr in sorted(pos) if issue - HISTORY_YEARS < yr <= issue]
            if len(hist) < 4:
                continue
            t = np.array([scenes[y].observed_on.year + (scenes[y].observed_on.timetuple().tm_yday - 0.5) / 365.25
                          for y in hist])
            y = np.array([pos[h] for h in hist])
            obs = pos.get(target, L)
            rate, _ = bf._recent_median_rate(t, y)
            risk = bf._recent_max_retreat_risk(t, y)
            method = "no_change" if river in ("padma", "teesta") else "half_trend"
            lead = max(0.25, (scenes[target].observed_on - scenes[issue].observed_on).days / 365.25)
            central = y[-1] + (bf.HALF_TREND_FACTOR * rate * lead if method == "half_trend" else 0.0)
            floor = settings.REGIONS.get(site, {}).get("bank_band_floor_m")
            sigma = bbc.app_sigma(t, y, method, floor) * math.sqrt(lead)
            rows.append({
                "reach": site, "group": river, "kind": ln["kind"], "side": ln["side"], "line": li,
                "row": ln["row"], "water_col": ln["water_col"], "d": ln["d"], "px": px,
                "block": int(ln["row"] * px // 2000), "issue": issue, "target": target,
                # known at issue time only: the strict one-edge rule fails on the issue-year mask
                "braided": bool(not strict_ok.get(issue, False)),
                "strict_target": bool(strict_ok.get(target, False)),
                "gone": target in gone, "last_m": float(y[-1]), "obs_m": float(obs), "L": L,
                "central_m": float(central), "sigma_m": float(sigma),
                "retreat_gt50": bool(obs - y[-1] > 50.0), "own_rate": float(rate),
                "max3_m": risk.get("max_3yr_retreat_m"),
                "mean_abs_move_m": float(np.mean(np.abs(np.diff(y)))) if len(y) >= 2 else 0.0,
                # stillness of the last 4 edges (3 moves): a protected / stopped bank keeps this small
                "recent_span_m": float(np.ptp(y[-4:])),
                "recent_max_move_m": float(np.max(np.abs(np.diff(y[-4:])))),
                "recent_years": float(t[-1] - t[-4]),
                "bank_lonlat": lonlat(ln, float(y[-1]), px),
            })
    return rows


def unet_features(cases: list[dict], roots: dict) -> None:
    model = jdt.DeepUNet()
    model.load_state_dict(torch.load(MODEL, map_location="cpu", weights_only=True))
    model.eval()
    for reach in sorted({c["reach"] for c in cases}):
        root, tr = roots[reach]
        _, _, coarse, px, agg = js.load(reach, root, tr)
        probs: dict[int, object] = {}
        for c in (c for c in cases if c["reach"] == reach):
            t = c["target"]
            if t not in probs:
                yrs = [t - jp.HIST + i for i in range(jp.HIST)]
                if not all(y in coarse for y in yrs):
                    probs[t] = None
                else:
                    x = np.stack([coarse[y] for y in yrs])
                    for i in range(1, jp.HIST):
                        x[i] = np.where(np.isfinite(x[i]), x[i], x[i - 1])
                    probs[t] = (jdt.predict16(model, x), x[-1])
            if probs[t] is None:
                c["unet_p"] = None
                continue
            prob, last = probs[t]
            s = c["last_m"] + np.arange(0.0, STRIP_M + 1.0, px)
            cols = (c["water_col"] - c["d"] * np.round(s / px)).astype(int) // agg
            row = c["row"] // agg
            cols = cols[(cols >= 0) & (cols < prob.shape[1])]
            if row >= prob.shape[0] or cols.size == 0:
                c["unet_p"] = None
                continue
            land = np.isfinite(last[row, cols]) & (last[row, cols] < 0.5)
            c["unet_p"] = float(prob[row, cols][land].max()) if land.any() else float(prob[row, cols].max())
        print(f"{reach}: U-Net features done", flush=True)


def X_of(cases: list[dict], extra: bool, dummies: bool = True) -> np.ndarray:
    m3 = np.log1p(np.array([max(0.0, c["max3_m"] or 0.0) for c in cases]))
    up = np.clip(np.array([c["unet_p"] for c in cases]), 1e-3, 1 - 1e-3)
    rate = np.array([c["own_rate"] for c in cases])
    cols = [m3, np.log(up / (1 - up)), np.sign(rate) * np.log1p(np.abs(rate)),
            np.log1p(np.array([c["mean_abs_move_m"] for c in cases]))]
    if dummies:
        cols += [np.array([c["group"] == g for c in cases], float) for g in RIVERS[1:]]
    if extra:
        cols += [np.array([c["braided"] for c in cases], float), np.array([c["kind"] == "char" for c in cases], float)]
    return np.column_stack(cols)


V1 = {"coef": (0.08781, 0.65172, -0.1167, 0.80532, 0.05461, -0.98633), "intercept": -4.94745}  # bank_risk_score.py


def v1_prob(cases: list[dict]) -> np.ndarray:
    """The first deployed score (fitted on strict-rule west banks), kept here so this comparison stays fixed."""
    out = []
    for c in cases:
        up = min(max(c["unet_p"], 1e-3), 1 - 1e-3)
        r = c["own_rate"]
        x = (math.log1p(max(0.0, c["max3_m"] or 0.0)), math.log(up / (1 - up)), math.copysign(math.log1p(abs(r)), r),
             math.log1p(max(0.0, c["mean_abs_move_m"])), float(c["group"] == "meghna"), float(c["group"] == "padma"))
        out.append(1 / (1 + math.exp(-(V1["intercept"] + sum(a * b for a, b in zip(V1["coef"], x))))))
    return np.array(out)


def scores(p: np.ndarray, y: np.ndarray) -> dict:
    out = {"n": int(len(y)), "obs_pct": round(100 * float(y.mean()), 1), "pred_pct": round(100 * float(p.mean()), 1),
           "brier": round(float(np.mean((p - y) ** 2)), 4)}
    if len(set(y.tolist())) > 1:
        out["auc"] = round(float(roc_auc_score(y, p)), 3)
        top = np.argsort(-p)[:max(1, int(round(0.2 * len(y))))]
        out["top20_hit_pct"] = round(100 * float(y[top].mean()), 1)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reuse", action="store_true", help="Reuse extend_cases.json (skip mask sampling and U-Net).")
    args = ap.parse_args()
    roots = {r: (root, bool(brm.SITES.get(r, {}).get("transpose"))) for r, root, _, _ in bbc.REACHES}
    path = OUT / "extend_cases.json"
    if args.reuse:
        cases = json.loads(path.read_text(encoding="utf-8"))
    else:
        cases = []
        for site, root, river, _ in bbc.REACHES:
            if not (root / f"{site}.json").is_file():
                continue
            got = collect(site, root, river)
            print(f"{site}: {len(got)} cases ({sum(c['kind'] == 'char' for c in got)} char, "
                  f"{sum(c['braided'] for c in got)} braided)", flush=True)
            cases += got
        unet_features(cases, roots)
        cases = [c for c in cases if c["unet_p"] is not None]
        path.write_text(json.dumps(cases, default=lambda o: o.item()), encoding="utf-8")

    def kind(c):
        return "char" if c["kind"] == "char" else "braided" if c["braided"] else "bank"

    main_c = [c for c in cases if c["group"] in RIVERS]
    y = np.array([c["retreat_gt50"] for c in main_c], float)
    reaches = sorted({c["reach"] for c in main_c})
    pred = {"base_rate": np.zeros(len(y)), "v1": v1_prob(main_c), "v2": np.zeros(len(y))}
    X2 = X_of(main_c, extra=True)
    kinds = np.array([kind(c) for c in main_c])
    grp = np.array([c["group"] for c in main_c])
    for re in reaches:
        te = np.array([c["reach"] == re for c in main_c]); tr = ~te
        for k in set(kinds[te]):
            m = te & (kinds == k)
            same = tr & (kinds == k) & (grp == grp[m][0])
            pred["base_rate"][m] = y[same].mean() if same.any() else y[tr].mean()
        lr = LogisticRegression(C=1.0, max_iter=2000).fit(X2[tr], y[tr])
        pred["v2"][te] = lr.predict_proba(X2[te])[:, 1]
    summ: dict = {"cases": len(main_c), "by_kind": {}, "by_reach": {}, "all": {}}
    for name, p in pred.items():
        summ["all"][name] = scores(p, y)
    for k in ("bank", "braided", "char"):
        m = kinds == k
        if m.any():
            summ["by_kind"][k] = {name: scores(p[m], y[m]) for name, p in pred.items()}
    for re in reaches:
        m = np.array([c["reach"] == re for c in main_c])
        summ["by_reach"][re] = {name: scores(p[m], y[m]) for name, p in pred.items()}
    # reliability of v2 (held-out) in 5 bins
    p = pred["v2"]
    q = np.quantile(p, np.linspace(0, 1, 6))
    summ["v2_reliability"] = [{"pred_pct": round(100 * float(p[(p >= a) & (p <= b)].mean()), 1),
                               "obs_pct": round(100 * float(y[(p >= a) & (p <= b)].mean()), 1),
                               "n": int(((p >= a) & (p <= b)).sum())} for a, b in zip(q[:-1], q[1:])]
    # band coverage per kind with the river multipliers
    cov = {}
    for k in ("bank", "braided", "char"):
        for g in RIVERS + ("teesta",):
            cs = [c for c in cases if kind(c) == k and c["group"] == g]
            if cs:
                z90, z50 = settings.BANK_BAND_Z[g]
                zz = np.array([abs(c["obs_m"] - c["central_m"]) / c["sigma_m"] for c in cs])
                cov[f"{g}/{k}"] = {"n": len(cs), "cover90_pct": round(100 * float(np.mean(zz <= z90)), 1),
                                   "cover50_pct": round(100 * float(np.mean(zz <= z50)), 1),
                                   "z90_needed": round(float(np.quantile(zz, 0.90)), 2),
                                   "z50_needed": round(float(np.quantile(zz, 0.50)), 2)}
    summ["band_coverage"] = cov
    final = LogisticRegression(C=1.0, max_iter=2000).fit(X2, y)
    model = {"version": 2, "features": ["log1p(max3_m)", "logit(unet_p)", "signed log1p(own_rate)",
                                        "log1p(mean_abs_move_m)", "is_meghna", "is_padma", "is_braided", "is_char"],
             "coef": [round(float(v), 5) for v in final.coef_[0]], "intercept": round(float(final.intercept_[0]), 5),
             "strip_m": STRIP_M, "trained_cases": int(len(y)), "target_years": f"{FIRST_TARGET}-2026",
             "reaches": reaches}

    # Teesta: own logistic, leave-one-block-out; adopted only if it beats the base rate held-out
    tc = [c for c in cases if c["group"] == "teesta"]
    if tc:
        yt = np.array([c["retreat_gt50"] for c in tc], float)
        Xt = X_of(tc, extra=True, dummies=False)
        blocks = np.array([c["block"] for c in tc])
        pt, pb, pv1 = np.zeros(len(yt)), np.zeros(len(yt)), np.zeros(len(yt))
        for b in sorted(set(blocks)):
            te = blocks == b; tr = ~te
            if len(set(yt[tr])) < 2:
                pt[te] = pb[te] = yt[tr].mean()
                continue
            pt[te] = LogisticRegression(C=1.0, max_iter=2000).fit(Xt[tr], yt[tr]).predict_proba(Xt[te])[:, 1]
            pb[te] = yt[tr].mean()
        tees = {"own_logistic": scores(pt, yt), "base_rate": scores(pb, yt),
                "jamuna_model_v2": scores(LogisticRegression(C=1.0, max_iter=2000).fit(X2, y).predict_proba(
                    X_of([{**c, "group": "jamuna"} for c in tc], extra=True))[:, 1], yt)}
        tees["adopted"] = bool(tees["own_logistic"]["brier"] < tees["base_rate"]["brier"]
                               and tees["own_logistic"].get("auc", 0.5) >= 0.6)
        summ["teesta"] = tees
        if tees["adopted"]:
            ft = LogisticRegression(C=1.0, max_iter=2000).fit(Xt, yt)
            model["teesta"] = {"features": ["log1p(max3_m)", "logit(unet_p)", "signed log1p(own_rate)",
                                            "log1p(mean_abs_move_m)", "is_braided", "is_char"],
                               "coef": [round(float(v), 5) for v in ft.coef_[0]],
                               "intercept": round(float(ft.intercept_[0]), 5), "trained_cases": int(len(yt))}
    model["skill"] = {"held_out_auc": summ["all"]["v2"].get("auc"), "brier": summ["all"]["v2"]["brier"],
                      "base_rate_brier": summ["all"]["base_rate"]["brier"],
                      "top20_hit_rate_pct": summ["all"]["v2"].get("top20_hit_pct"),
                      "base_rate_pct": summ["all"]["v2"]["obs_pct"]}
    (OUT / "risk_model_v2.json").write_text(json.dumps(model, indent=1), encoding="utf-8")
    (OUT / "extend_summary.json").write_text(json.dumps(summ, indent=1), encoding="utf-8")
    print(json.dumps({k: summ[k] for k in ("all", "by_kind", "band_coverage")}, indent=1))
    print(json.dumps(summ.get("teesta"), indent=1))
    print(json.dumps(summ["by_reach"].get("padma_rajshahi"), indent=1))
    print(json.dumps(model, indent=1))


if __name__ == "__main__":
    main()
