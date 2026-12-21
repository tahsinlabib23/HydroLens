"""Pond-loss model: retrain on the ground-truth table, compare with the current model, promote only on approval.

1. Rebuilds the ground-truth table (canalwatchai/ground_truth.py) and loads every checked 0.3-100 ha point that has a
   full-year time series (run scripts/canal_timeseries_extract.py first for newly checked points).
2. NEW points = checked points the current model never saw (not in pond_loss_used_vids.json). They are the fair test:
     current model     scored directly (it never trained on them)
     candidate         for each site, trained on every point except that site's new points (so, like the current
                       model, it may have seen older points from the same site; holding out whole sites here
                       would handicap only the candidate)
   compared at the same flagged share (top 20 %), with a 95 % bootstrap over sites.
   Points from the model's own flagged spots (stratum queue_flagged, build_review_queue.py --flagged) are used for
   training only: the model picked them, so scoring on them would be unfair. They never count in any score.
3. Also reports the candidate's leave-one-site-out score on all points, next to the current model's recorded one.
4. Recommends PROMOTE only if there are enough new points (>= 30, >= 8 real) and the candidate is not worse on them
   (AUC and precision) and not worse overall by more than 0.01 AUC. A person still decides.

    .venv\\Scripts\\python.exe scripts\\pond_retrain_compare.py            # compare only (writes a report)
    .venv\\Scripts\\python.exe scripts\\pond_retrain_compare.py --promote  # archive current, train + install candidate
    .venv\\Scripts\\python.exe scripts\\pond_retrain_compare.py --rollback # put the previous model back

After --promote or --rollback, rebuild the purple map layer: scripts\\build_pond_loss_layers.py
Reports: .data/evaluations/pond_loss/<timestamp>.json and history.jsonl
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ground_truth, settings  # noqa: E402
from canalwatchai.canal_change_detect import FEATURES, point_features  # noqa: E402
import canal_timeseries_test as tst  # noqa: E402
from build_pond_loss_layers import MAX_HA, MIN_HA, MODEL, _model  # noqa: E402

ARCHIVE = settings.DATA_DIR / "models" / "archive"
EVAL_DIR = settings.DATA_DIR / "evaluations" / "pond_loss"
USED = tst.LAB / "pond_loss_used_vids.json"
SHARE = 0.2
MIN_NEW, MIN_NEW_REAL = 30, 8
TRAIN_ONLY_STRATA = {"queue_flagged"}  # picked by the model itself: train on them, never score on them


def load_points() -> dict:
    gt = ground_truth.build(write=False)["rows"]  # read only: a full build (with field reports) is ground_truth.py's job
    label = {r["vid"]: r["label"] for r in gt if r["label"] in ground_truth.REAL + ground_truth.NOT}
    stratum = {r["vid"]: r["stratum"] for r in gt}
    size = {r["vid"]: float(r["water_body_ha"]) for r in gt if r["water_body_ha"] not in ("", None)}
    feats, raw, site, y, vids, missing = [], [], [], [], [], 0
    seen = set()
    for f in sorted((tst.LAB / "timeseries").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in d["points"].items():
            if vid in seen or vid not in label or not (MIN_HA <= size.get(vid, -1) <= MAX_HA):
                continue
            ft = point_features(ts, d["meta"])
            if not ft:
                continue
            seen.add(vid)
            feats.append([ft[k] for k in FEATURES])
            raw.append(ft)
            site.append(d["meta"]["site"])
            y.append(int(label[vid] in ground_truth.REAL))
            vids.append(vid)
    for vid, lab in label.items():
        if vid not in seen and MIN_HA <= size.get(vid, -1) <= MAX_HA:
            missing += 1
    X = np.array(feats, float)
    scored = np.array([stratum.get(v) not in TRAIN_ONLY_STRATA for v in vids], bool)
    return {"X": X, "raw": raw, "y": np.array(y), "site": np.array(site), "vid": np.array(vids), "scored": scored,
            "no_timeseries": missing}


def fill(X, med):
    return np.where(np.isfinite(X), X, med)


def at_share(y, s, share=SHARE):
    k = max(1, int(round(share * len(y))))
    flag = np.zeros(len(y), bool)
    flag[np.argsort(-s, kind="stable")[:k]] = True
    return flag


def summarize(y, s):
    flag = at_share(y, s)
    return {"n": int(len(y)), "real": int(y.sum()),
            "auc": round(float(roc_auc_score(y, s)), 3) if 0 < y.sum() < len(y) else None,
            "precision": round(float(y[flag].mean()), 3), "recall": round(float(y[flag].sum() / max(1, y.sum())), 3)}


def boot(y, a, b, site, n=2000, seed=11):
    rng = np.random.default_rng(seed)
    sites = np.unique(site)
    da, dp = [], []
    for _ in range(n):
        idx = np.concatenate([np.flatnonzero(site == s) for s in rng.choice(sites, len(sites))])
        yy = y[idx]
        if 0 < yy.sum() < len(yy):
            da.append(roc_auc_score(yy, b[idx]) - roc_auc_score(yy, a[idx]))
            fa, fb = at_share(yy, a[idx]), at_share(yy, b[idx])
            dp.append(yy[fb].mean() - yy[fa].mean())
    pct = lambda v: [round(float(np.percentile(v, 2.5)), 3), round(float(np.percentile(v, 97.5)), 3)] if v else None  # noqa: E731
    return {"auc_diff_95ci": pct(da), "precision_diff_95ci": pct(dp)}


def compare() -> dict:
    d = load_points()
    X, y, site, vid = d["X"], d["y"], d["site"], d["vid"]
    used = set(json.loads(USED.read_text())) if USED.is_file() else set()
    scored = d["scored"]
    new = np.array([v not in used for v in vid]) & scored
    med = np.nanmedian(X, axis=0)
    Xf = fill(X, med)
    report = {"run_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "points_with_timeseries": int(len(y)), "real": int(y.sum()), "sites": int(len(set(site))),
              "new_points": int(new.sum()), "new_real": int(y[new].sum()),
              "checked_points_without_timeseries": d["no_timeseries"],
              "train_only_points": int((~scored).sum()), "train_only_real": int(y[~scored].sum())}
    # candidate, each site held out (all points)
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        p[te] = y[~te].mean() if len(set(y[~te])) < 2 else _model().fit(Xf[~te], y[~te]).predict_proba(Xf[te])[:, 1]
    report["candidate_all_points_site_held_out"] = summarize(y[scored], p[scored])
    current = joblib.load(MODEL) if MODEL.is_file() else None
    report["current_recorded"] = (current or {}).get("metrics")
    if current is None:
        report["recommendation"] = "no current model installed: promote the candidate after review"
        return report
    if new.sum() == 0:
        report["recommendation"] = ("keep current: no new checked points with time series yet. Check points on the review "
                                    "page, add them to user_checks.csv, then run scripts/canal_timeseries_extract.py.")
        return report
    # the current model is scored on its own feature list (it may predate a feature change)
    cur_feats = current.get("features") or list(FEATURES)
    Xcur = np.array([[d["raw"][i].get(k, np.nan) for k in cur_feats] for i in np.flatnonzero(new)], float)
    Xc = fill(Xcur, np.array(current["fill"]))
    cur = current["model"].predict_proba(Xc)[:, 1]
    # candidate on the same footing as the current model: for each site, train on everything except that site's
    # new points (older points from the same site stay in, as they did for the current model)
    cand_all = np.zeros(len(y))
    for s in sorted(set(site[new])):
        te = (site == s) & new
        cand_all[te] = _model().fit(Xf[~te], y[~te]).predict_proba(Xf[te])[:, 1]
    cand = cand_all[new]
    report["on_new_points"] = {"current": summarize(y[new], cur), "candidate": summarize(y[new], cand),
                               **boot(y[new], cur, cand, site[new])}
    enough = new.sum() >= MIN_NEW and y[new].sum() >= MIN_NEW_REAL
    c_new, k_new = report["on_new_points"]["current"], report["on_new_points"]["candidate"]
    overall_ok = (report["candidate_all_points_site_held_out"]["auc"] or 0) >= (current["metrics"].get("held_out_site_auc", 0) - 0.01)
    better = (k_new["auc"] or 0) >= (c_new["auc"] or 0) and k_new["precision"] >= c_new["precision"]
    if not enough:
        report["recommendation"] = (f"keep current: only {int(new.sum())} new points ({int(y[new].sum())} real); "
                                    f"need {MIN_NEW} and {MIN_NEW_REAL} real for a fair comparison")
    elif better and overall_ok:
        report["recommendation"] = "PROMOTE (after a person reviews this report): candidate is not worse on new points or overall"
    else:
        report["recommendation"] = "keep current: candidate is worse on new points or overall"
    return report


def write_report(rep: dict) -> Path:
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    out = EVAL_DIR / f"{rep['run_at'].replace(':', '').replace('+0000', 'Z')}.json"
    out.write_text(json.dumps(rep, indent=1), encoding="utf-8")
    with (EVAL_DIR / "history.jsonl").open("a", encoding="utf-8") as h:
        h.write(json.dumps({k: rep.get(k) for k in ("run_at", "action", "new_points", "new_real", "recommendation")}) + "\n")
    return out


def promote() -> dict:
    import build_pond_loss_layers as bpl
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    saved = []
    if MODEL.is_file():
        shutil.copy2(MODEL, ARCHIVE / f"pond_loss_logistic_{stamp}.joblib")
        saved.append(f"pond_loss_logistic_{stamp}.joblib")
        if USED.is_file():
            shutil.copy2(USED, ARCHIVE / f"pond_loss_used_vids_{stamp}.json")
    bundle = bpl.train()  # trains on every checked point, writes the model and pond_loss_used_vids.json
    _manifest()
    return {"action": "promote", "archived": saved, "new_metrics": bundle["metrics"]}


def rollback() -> dict:
    olds = sorted(ARCHIVE.glob("pond_loss_logistic_*.joblib"))
    if not olds:
        raise SystemExit("No archived pond-loss model to roll back to.")
    prev = olds[-1]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    if MODEL.is_file():
        shutil.copy2(MODEL, ARCHIVE / f"rolled_back_pond_loss_logistic_{stamp}.joblib")
    shutil.copy2(prev, MODEL)
    used_prev = ARCHIVE / prev.name.replace("pond_loss_logistic_", "pond_loss_used_vids_").replace(".joblib", ".json")
    if used_prev.is_file():
        shutil.copy2(used_prev, USED)
    prev.rename(prev.with_name("restored_" + prev.name))  # so a second rollback goes one step further back
    _manifest()
    return {"action": "rollback", "restored": prev.name}


def _manifest() -> None:
    import subprocess
    subprocess.run([sys.executable, str(ROOT / "scripts" / "build_model_manifest.py")], check=False)


def main() -> None:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--promote", action="store_true")
    g.add_argument("--rollback", action="store_true")
    args = ap.parse_args()
    if args.rollback:
        rep = {"run_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), **rollback()}
    else:
        rep = compare()
        rep["action"] = "compare"
        if args.promote:
            rep.update(promote())
    path = write_report(rep)
    print(json.dumps(rep, indent=1))
    print("report:", path)
    if rep.get("action") in ("promote", "rollback"):
        print("Now rebuild the map layer: .venv\\Scripts\\python.exe scripts\\build_pond_loss_layers.py")


if __name__ == "__main__":
    main()
