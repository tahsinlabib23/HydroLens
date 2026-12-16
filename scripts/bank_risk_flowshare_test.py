"""Does the share of the river's flow next to a bank improve Bank-Risk v3? (docs/guides/bank-risk-morphology-check.md)

The morphology check found no gain from static planform features, and argued that dry-season masks cannot show
which channel carries the monsoon flow. RivGraph estimates how flow splits between braid channels from channel
widths. This test does the same thing directly on the cached yearly masks, without RivGraph:

  adj_width_share   width of the water channel touching the bank / all water width across the river (same row,
                    3-row median, up to 10 km offshore; water runs < 60 m ignored as ponds/noise)
  adj_is_widest     1 if the channel touching the bank is the widest channel on that cross-section
  adj_share_change  adj_width_share now minus one year earlier (a channel switching towards the bank)

Same cases, same held-out-reach (LORO) and held-out-year (LOYO) protocol and paired reach bootstrap as the
morphology check. Output: .data/research/bank_morphology/flowshare_summary.json
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import bank_risk_morphology_test as brm_test  # noqa: E402

FEATURES = ["adj_width_share", "adj_is_widest", "adj_share_change"]
MAX_OFFSHORE_M = 10_000.0
MIN_RUN_M = 60.0


def _row_runs(codes: np.ndarray, px: float) -> list[tuple[int, int]]:
    """Water runs (start, length in px) along a 1-D slice ordered from the bank outwards."""
    is_w = codes == 2
    runs, i, n = [], 0, len(is_w)
    min_px = max(1, int(round(MIN_RUN_M / px)))
    while i < n:
        if is_w[i]:
            j = i
            while j < n and is_w[j]:
                j += 1
            if j - i >= min_px:
                runs.append((i, j - i))
            i = j
        else:
            i += 1
    return runs


def flow_share(mask: np.ndarray, row: int, bank_col: int, d: int, px: float) -> tuple[float, float] | None:
    h, w = mask.shape
    steps = np.arange(0, int(round(MAX_OFFSHORE_M / px)))
    cols = bank_col + d * steps
    cols = cols[(cols >= 0) & (cols < w)]
    if cols.size < 20:
        return None
    shares, widest = [], []
    for r in (row - 1, row, row + 1):
        if not (0 <= r < h):
            continue
        codes = mask[r, cols]
        if float(np.mean((codes == 1) | (codes == 2))) < 0.7:
            continue
        runs = _row_runs(codes, px)
        if not runs:
            continue
        total = sum(L for _, L in runs)
        # the channel touching the bank: first water run that starts within 300 m of the bank line
        near = [(s, L) for s, L in runs if s * px <= 300.0]
        adj = near[0][1] if near else 0
        shares.append(adj / total if total else 0.0)
        widest.append(1.0 if adj and adj == max(L for _, L in runs) else 0.0)
    if not shares:
        return None
    return float(np.median(shares)), float(np.round(np.mean(widest)))


def case_features(case: dict[str, Any], masks: dict[int, np.ndarray], px: float) -> dict[str, float]:
    issue = int(case["issue"])
    m_now = masks[issue]
    h, w = m_now.shape
    row, d = int(case["row"]), int(case["d"])
    bank_col = int(round(float(case["water_col"]) - d * float(case["last_m"]) / px))
    bank_col = max(0, min(w - 1, bank_col))
    now = flow_share(m_now, row, bank_col, d, px)
    prev = flow_share(masks[issue - 1], row, bank_col, d, px) if (issue - 1) in masks else None
    share = now[0] if now else 0.0
    return {
        "adj_width_share": share,
        "adj_is_widest": now[1] if now else 0.0,
        "adj_share_change": (share - prev[0]) if (now and prev) else 0.0,
        "_fs_ok": 1.0 if now else 0.0,
    }


def main() -> None:
    cases = json.loads(brm_test.CASES_PATH.read_text(encoding="utf-8"))
    reach_meta = {r: (root, bool(brm_test.brm.SITES.get(r, {}).get("transpose"))) for r, root, _, _ in brm_test.bbc.REACHES}
    by_reach: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in cases:
        by_reach[c["reach"]].append(c)
    print(f"{len(cases)} cases across {len(by_reach)} reaches; measuring flow share...", flush=True)
    for reach, rcases in sorted(by_reach.items()):
        root, trans = reach_meta[reach]
        masks, px = brm_test._load_reach_masks(reach, root, trans)
        for c in rcases:
            c.update(case_features(c, masks, px))

    main_c = [c for c in cases if c["group"] in brm_test.RIVERS]
    y = np.array([c["retreat_gt50"] for c in main_c], float)
    reaches = np.array([c["reach"] for c in main_c])
    years = np.array([c["target"] for c in main_c])
    kinds = np.array(["char" if c["kind"] == "char" else "braided" if c["braided"] else "bank" for c in main_c])
    ok = np.array([c["_fs_ok"] for c in main_c]) > 0

    X3 = brm_test.X_v3(main_c, dummies=True)
    Xf = np.array([[c[k] for k in FEATURES] for c in main_c], float)
    X3f = np.hstack([X3, Xf])

    from sklearn.metrics import roc_auc_score

    univariate = {}
    for i, k in enumerate(FEATURES):
        v = Xf[ok, i]
        univariate[k] = {
            "raw_auc": round(float(roc_auc_score(y[ok], v)), 4),
            "mean_retreat": round(float(v[y[ok] == 1].mean()), 3),
            "mean_stable": round(float(v[y[ok] == 0].mean()), 3),
        }

    base_r = brm_test.oof_logistic(X3, y, reaches, scale=True)
    plus_r = brm_test.oof_logistic(X3f, y, reaches, scale=True)
    base_y = brm_test.oof_logistic(X3, y, years, scale=True)
    plus_y = brm_test.oof_logistic(X3f, y, years, scale=True)
    gb_base_r = brm_test.oof_gbdt(X3, y, reaches)
    gb_plus_r = brm_test.oof_gbdt(X3f, y, reaches)

    sm = brm_test.score_metrics
    summary = {
        "main_cases": len(main_c),
        "measured_share_pct": round(100 * float(ok.mean()), 1),
        "univariate": univariate,
        "loro": {"v3": sm(base_r, y), "v3_plus_flowshare": sm(plus_r, y),
                 "brier_diff_ci95": brm_test.paired_brier_ci(base_r, plus_r, y, reaches),
                 "gbdt_v3": sm(gb_base_r, y), "gbdt_v3_plus_flowshare": sm(gb_plus_r, y)},
        "loyo": {"v3": sm(base_y, y), "v3_plus_flowshare": sm(plus_y, y),
                 "brier_diff_ci95": brm_test.paired_brier_ci(base_y, plus_y, y, years)},
        "by_kind_loro": {k: {"v3": sm(base_r[kinds == k], y[kinds == k]),
                             "v3_plus_flowshare": sm(plus_r[kinds == k], y[kinds == k])}
                         for k in ("bank", "braided", "char") if (kinds == k).any()},
    }
    out = brm_test.OUT_DIR / "flowshare_summary.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
