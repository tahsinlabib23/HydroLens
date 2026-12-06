"""Stage 2 of the 2D water-mask forecast: does it hold on reaches it never saw, against a recent-activity baseline?

Train: Sariakandi + Kazipur (Jamuna), targets <= 2014, with 90-degree rotations and flips so the model doesn't assume a
north-south river. Test:
  held-out reaches (never in training): Jamuna at Sirajganj (CEGIS hotspots JL06-09), Lower Meghna at Chandpur,
    Padma below Goalundo, Haimchar (Lower Meghna) - all target years 1995-2025
  the training reaches, target years 2015-2025 only (time held out)
Pixel score: which land pixels at year Y are water at Y+1, AUC of the U-Net probability against
  proximity   share of water within ~450 m at Y
  recent      share of pixels within ~450 m that turned land -> water in the last 3 years (recent bank activity)
Bank score (transects; Padma transposed as in its backtest; windows seeded 2002 and 2012): bank-position error vs
  half-trend, and big-retreat (> 50 m) AUC vs the 3-year maximum retreat.

Writes .data/research/jamunet_stage2/summary.json and docs/guides/jamunet-stage2.md.
"""
from __future__ import annotations

import json
import sys
import time
from datetime import date
from pathlib import Path

import numpy as np
import rasterio
import torch
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402
import jamunet_pilot as jp  # noqa: E402

OUT = settings.DATA_DIR / "research" / "jamunet_stage2"
REPORT = ROOT / "docs" / "guides" / "jamunet-stage2.md"
LONG = settings.DATA_DIR / "reference" / "river_long_masks"
TRAIN = [("sariakandi", bjl.IN_DIR, False), ("kazipur", bjl.IN_DIR, False)]
HELD = [("jamuna_sirajganj_hotspots", LONG, False), ("chandpur_meghna", LONG, False),
        ("padma_23p62_90p04", LONG, True), ("haimchar_meghna", LONG, False)]
WINDOWS = ((2002, 2003, 2012), (2012, 2013, 2025))


def load(site: str, root: Path, transpose: bool):
    scenes = dict(bjl.read_scenes(root, site))
    full, coarse, px = {}, {}, None
    for y, s in scenes.items():
        with rasterio.open(s.path) as src:
            m = src.read(1)
            px = src.transform.a
        if transpose:
            m = np.ascontiguousarray(m.T)
        full[y] = m
    agg = max(1, int(round(30.0 / px)))
    for y, m in full.items():
        h, w = (m.shape[0] // agg) * agg, (m.shape[1] // agg) * agg
        blk = m[:h, :w].reshape(h // agg, agg, w // agg, agg)
        valid = (blk > 0).mean((1, 3))
        water = (blk == 2).sum((1, 3)) / np.maximum((blk > 0).sum((1, 3)), 1)
        coarse[y] = np.where(valid >= 0.5, water, np.nan).astype(np.float32)
    return scenes, full, coarse, px, agg


def train(train_set):
    torch.manual_seed(0); rng = np.random.default_rng(0)
    model = jp.UNet(); opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    for ep in range(jp.EPOCHS):
        model.train(); tot = 0.0
        for _ in range(jp.STEPS):
            xs, ys = [], []
            while len(xs) < jp.BATCH:
                x, y, _ = train_set[rng.integers(len(train_set))]
                H, W = y.shape
                r, c = rng.integers(0, H - jp.PATCH), rng.integers(0, W - jp.PATCH)
                xp, yp = np.nan_to_num(x[:, r:r + jp.PATCH, c:c + jp.PATCH], nan=0.5), y[r:r + jp.PATCH, c:c + jp.PATCH]
                if np.isfinite(yp).mean() < 0.5:
                    continue
                k = int(rng.integers(4))
                xp, yp = np.rot90(xp, k, (1, 2)), np.rot90(yp, k)
                if rng.random() < 0.5:
                    xp, yp = xp[:, :, ::-1], yp[:, ::-1]
                xs.append(np.ascontiguousarray(xp)); ys.append(np.ascontiguousarray(yp))
            X = torch.from_numpy(np.stack(xs)); Y = torch.from_numpy(np.stack(ys))[:, None]
            m = torch.isfinite(Y)
            loss = F.binary_cross_entropy_with_logits(model(X)[m], torch.nan_to_num(Y)[m])
            opt.zero_grad(); loss.backward(); opt.step(); tot += float(loss)
        if ep % 10 == 9:
            print(f"  epoch {ep + 1}/{jp.EPOCHS} loss {tot / jp.STEPS:.4f}", flush=True)
    model.eval()
    return model


def evaluate(model, site_data, targets_pixel, targets_bank) -> dict:
    scenes, full, coarse, px, agg = site_data
    seq = {t: x for x, _, t in jp.samples(coarse, targets_pixel)}
    pm, pprox, prec, py = [], [], [], []
    preds = {}
    for t, x in seq.items():
        if t - 1 not in coarse:
            continue
        prob = jp.predict(model, x)
        preds[t] = prob
        last, truth = coarse[t - 1], coarse[t]
        ok = np.isfinite(last) & np.isfinite(truth)
        land0 = ok & (last < 0.5)
        if t - 4 in coarse:
            gained = ((np.nan_to_num(last) >= 0.5) & (np.nan_to_num(coarse[t - 4], nan=1.0) < 0.5)).astype(np.float32)
        else:
            gained = np.zeros_like(last)
        pm.append(prob[land0]); pprox.append(jp.box_mean(last, 15)[land0]); prec.append(jp.box_mean(gained, 15)[land0])
        py.append(truth[land0] >= 0.5)
    out = {}
    if pm:
        pm, pprox, prec, py = map(np.concatenate, (pm, pprox, prec, py))
        out["pixel"] = {"events": int(py.sum()), "land_pixels": int(py.size), "auc_unet": jp.auc(pm, py),
                        "auc_proximity": jp.auc(pprox, py), "auc_recent_activity": jp.auc(prec, py),
                        "auc_proximity_plus_recent": jp.auc(pprox + prec, py)}
    bank = []
    for seed, first, last_t in WINDOWS:
        if seed not in full:
            continue
        transects = seed_transects(full[seed], px, px)
        for t in range(first, last_t + 1):
            if t not in targets_bank or t not in preds or t not in full or t - 1 not in full:
                continue
            up = np.repeat(np.repeat(preds[t], agg, 0), agg, 1)
            codes = np.zeros(full[t].shape, np.uint8)
            hh, ww = min(up.shape[0], codes.shape[0]), min(up.shape[1], codes.shape[1])
            v10 = full[t - 1][:hh, :ww] > 0
            codes[:hh, :ww][v10] = np.where(up[:hh, :ww][v10] >= 0.5, 2, 1)
            for tr in transects:
                hist = []
                for y in range(t - bjl.TRAIN_YEARS, t):
                    if y in full:
                        _, p_ = measure(full[y], tr, px)
                        if p_ is not None:
                            hist.append((scenes[y].observed_on, p_))
                _, obs = measure(full[t], tr, px)
                _, pred = measure(codes, tr, px)
                if obs is None or pred is None or not hist or hist[-1][0] != scenes[t - 1].observed_on:
                    continue
                rate = bjl._median_rate(hist)
                if rate is None:
                    continue
                lead = (date(t, 12, 15) - scenes[t - 1].observed_on).days / DAYS_PER_YEAR
                vals = [v for _, v in hist]; moves = [b - a for a, b in zip(vals, vals[1:])]
                bank.append((obs, vals[-1], vals[-1] + 0.5 * rate * lead, pred, max(moves[-3:]) if moves else 0.0))
    if bank:
        b = np.asarray(bank); obs, last, half, unet, max3 = b.T
        ev = (obs - last) > 50
        out["banks"] = {"cases": len(bank), "big_retreats": int(ev.sum()),
                        "mae_half_trend_m": round(float(np.mean(np.abs(obs - half))), 1),
                        "mae_unet_m": round(float(np.mean(np.abs(obs - unet))), 1),
                        "mae_no_change_m": round(float(np.mean(np.abs(obs - last))), 1),
                        "risk_auc_unet": jp.auc(unet - last, ev), "risk_auc_max3": jp.auc(max3, ev),
                        "risk_auc_half_trend": jp.auc(half - last, ev)}
    return out


def main() -> None:
    torch.set_num_threads(4)
    data = {name: load(name, root, tr) for name, root, tr in TRAIN + HELD}
    train_set = [s for name, _, _ in TRAIN for s in jp.samples(data[name][2], range(1992, jp.TRAIN_MAX + 1))]
    print(f"training sequences: {len(train_set)}", flush=True)
    t0 = time.time(); model = train(train_set); print(f"trained in {(time.time() - t0) / 60:.1f} min", flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), OUT / "unet_rot.pt")
    res = {"training_sequences": len(train_set), "sites": {}}
    for name, _, _ in HELD:
        res["sites"][name] = {"role": "held-out reach (never trained on)",
                              **evaluate(model, data[name], range(1995, 2026), set(range(2003, 2026)))}
        print(name, json.dumps(res["sites"][name]), flush=True)
    for name, _, _ in TRAIN:
        res["sites"][name] = {"role": "training reach, test years 2015-2025",
                              **evaluate(model, data[name], range(2015, 2026), set(range(2015, 2026)))}
        print(name, json.dumps(res["sites"][name]), flush=True)
    (OUT / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    L = ["# Stage 2: 2D water-mask forecast on reaches it never saw", "",
         "*Generated by `scripts/jamunet_stage2.py`.* U-Net trained on Sariakandi + Kazipur (targets ≤ 2014, rotation "
         "augmentation). Pixel AUC: which land pixels become water next year. *Recent activity* = share of pixels within "
         "~450 m that turned to water in the last 3 years.", "",
         "| Reach | Role | Erosion events | U-Net AUC | Water nearby | Recent activity | Nearby + recent |", "|---|---|---|---|---|---|---|"]
    for name, v in res["sites"].items():
        p = v.get("pixel", {})
        L.append(f"| {name} | {v['role']} | {p.get('events', 0):,} | **{p.get('auc_unet')}** | {p.get('auc_proximity')} | "
                 f"{p.get('auc_recent_activity')} | {p.get('auc_proximity_plus_recent')} |")
    L += ["", "| Reach | Bank cases (big retreats) | Half-trend error | U-Net error | No-change error | Risk AUC U-Net | Risk AUC 3-yr max |",
          "|---|---|---|---|---|---|---|"]
    for name, v in res["sites"].items():
        b = v.get("banks")
        if b:
            L.append(f"| {name} | {b['cases']} ({b['big_retreats']}) | {b['mae_half_trend_m']} m | {b['mae_unet_m']} m | "
                     f"{b['mae_no_change_m']} m | {b['risk_auc_unet']} | {b['risk_auc_max3']} |")
    REPORT.write_text("\n".join(L) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
