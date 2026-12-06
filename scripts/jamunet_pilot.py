"""Pilot: 2D spatio-temporal water-mask forecasting (JamUNet-style) for the Jamuna, scored against our 1D baselines.

Inputs: the long backtest's post-monsoon masks (Sariakandi, Kazipur; 1988-2026), aggregated to 30 m (water fraction).
Model: a small U-Net takes the masks of years Y-3..Y (4 channels) and predicts the water probability for Y+1.
Split by time: training targets <= 2014, test targets 2015-2025 (no test year is ever seen in training).

Scores on the test years:
  pixel   erosion events (land at Y -> water at Y+1): AUC of the model's water probability, against a proximity baseline
          (share of water within ~450 m at Y); and the share of all pixels predicted right vs "no change"
  banks   the long backtest's 2012-seeded transects (Jamuna west bank): bank position measured on the predicted mask vs
          half-trend and no-change (mean absolute error), and erosion risk (retreat > 50 m) AUC vs the 3-year maximum
          retreat signal (docs/guides/erosion-risk-forecast.md)

Writes .data/research/jamunet_pilot/summary.json and docs/guides/jamunet-pilot.md.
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
import torch.nn as nn
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

OUT = settings.DATA_DIR / "research" / "jamunet_pilot"
REPORT = ROOT / "docs" / "guides" / "jamunet-pilot.md"
AGG, HIST, PATCH = 3, 4, 96          # 10 m -> 30 m; 4 input years; 96 px = 2.9 km patches
TRAIN_MAX, TEST = 2014, range(2015, 2026)
EPOCHS, STEPS, BATCH = 40, 60, 16


def load(pilot: str):
    scenes = dict(bjl.read_scenes(bjl.IN_DIR, pilot))
    full, coarse = {}, {}
    for y, s in scenes.items():
        with rasterio.open(s.path) as src:
            m = src.read(1)
            px = src.transform.a
        full[y] = m
        h, w = (m.shape[0] // AGG) * AGG, (m.shape[1] // AGG) * AGG
        blk = m[:h, :w].reshape(h // AGG, AGG, w // AGG, AGG)
        valid = (blk > 0).mean((1, 3))
        water = (blk == 2).sum((1, 3)) / np.maximum((blk > 0).sum((1, 3)), 1)
        coarse[y] = (np.where(valid >= 0.5, water, np.nan)).astype(np.float32)
    return scenes, full, coarse, px


def samples(coarse: dict, targets) -> list[tuple[np.ndarray, np.ndarray, int]]:
    out = []
    for t in targets:
        yrs = [t - HIST + i for i in range(HIST)]
        if t not in coarse or not all(y in coarse for y in yrs):
            continue
        x = np.stack([coarse[y] for y in yrs])
        for i in range(1, HIST):  # fill gaps with the previous year
            x[i] = np.where(np.isfinite(x[i]), x[i], x[i - 1])
        out.append((x, coarse[t], t))
    return out


class UNet(nn.Module):
    def __init__(self, c_in: int = HIST, b: int = 24) -> None:
        super().__init__()
        blk = lambda i, o: nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
                                         nn.Conv2d(o, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True))
        self.e1, self.e2, self.e3 = blk(c_in, b), blk(b, 2 * b), blk(2 * b, 4 * b)
        self.u2, self.d2 = nn.ConvTranspose2d(4 * b, 2 * b, 2, 2), blk(4 * b, 2 * b)
        self.u1, self.d1 = nn.ConvTranspose2d(2 * b, b, 2, 2), blk(2 * b, b)
        self.out = nn.Conv2d(b, 1, 1)

    def forward(self, x):
        last = x[:, -1:]                                     # predict a change on top of the last year (residual)
        e1 = self.e1(x); e2 = self.e2(F.max_pool2d(e1, 2)); e3 = self.e3(F.max_pool2d(e2, 2))
        d2 = self.d2(torch.cat([self.u2(e3), e2], 1)); d1 = self.d1(torch.cat([self.u1(d2), e1], 1))
        logit_last = torch.logit(last.clamp(0.02, 0.98))
        return self.out(d1) + logit_last


def train(train_set) -> UNet:
    torch.manual_seed(0); rng = np.random.default_rng(0)
    model = UNet(); opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    for ep in range(EPOCHS):
        model.train(); tot = 0.0
        for _ in range(STEPS):
            xs, ys = [], []
            while len(xs) < BATCH:
                x, y, _ = train_set[rng.integers(len(train_set))]
                H, W = y.shape
                r, c = rng.integers(0, H - PATCH), rng.integers(0, W - PATCH)
                xp, yp = np.nan_to_num(x[:, r:r + PATCH, c:c + PATCH], nan=0.5), y[r:r + PATCH, c:c + PATCH]
                if np.isfinite(yp).mean() < 0.5:
                    continue
                if rng.random() < 0.5:  # left-right flip only (banks mirror; flow direction kept)
                    xp, yp = xp[:, :, ::-1], yp[:, ::-1]
                xs.append(xp.copy()); ys.append(yp.copy())
            X = torch.from_numpy(np.stack(xs)); Y = torch.from_numpy(np.stack(ys))[:, None]
            m = torch.isfinite(Y); Yt = torch.nan_to_num(Y)
            loss = F.binary_cross_entropy_with_logits(model(X)[m], Yt[m])
            opt.zero_grad(); loss.backward(); opt.step(); tot += float(loss)
        print(f"  epoch {ep + 1}/{EPOCHS} loss {tot / STEPS:.4f}", flush=True)
    model.eval()
    return model


def predict(model: UNet, x: np.ndarray) -> np.ndarray:
    H, W = x.shape[1:]
    hp, wp = (-H) % 4, (-W) % 4
    xi = np.pad(np.nan_to_num(x, nan=0.5), ((0, 0), (0, hp), (0, wp)), mode="edge")
    with torch.no_grad():
        p = torch.sigmoid(model(torch.from_numpy(xi[None]).float()))[0, 0].numpy()
    return p[:H, :W]


def auc(s: np.ndarray, y: np.ndarray) -> float | None:
    if y.sum() < 5 or (~y).sum() < 5:
        return None
    r = np.argsort(np.argsort(s)) + 1.0
    return round(float((r[y].sum() - y.sum() * (y.sum() + 1) / 2) / (y.sum() * (~y).sum())), 3)


def box_mean(a: np.ndarray, size: int) -> np.ndarray:
    pad = size // 2
    c = np.pad(np.nan_to_num(a), pad, mode="edge").cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    return (c[size:, size:] - c[:-size, size:] - c[size:, :-size] + c[:-size, :-size]) / (size * size)


def main() -> None:
    torch.set_num_threads(4)
    data = {p: load(p) for p in bjl.PILOTS}
    train_set = [s for p in bjl.PILOTS for s in samples(data[p][2], range(1992, TRAIN_MAX + 1))]
    print(f"training sequences: {len(train_set)}", flush=True)
    t0 = time.time(); model = train(train_set); print(f"trained in {(time.time() - t0) / 60:.1f} min", flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), OUT / "unet.pt")
    pix_model, pix_prox, pix_y, acc_m, acc_p, n_pix = [], [], [], 0, 0, 0
    bank = []
    for pilot in bjl.PILOTS:
        scenes, full, coarse, px = data[pilot]
        seq = {t: x for x, _, t in samples(coarse, TEST)}
        transects = seed_transects(full[2012], px, px) if 2012 in full else []
        for t in TEST:
            if t not in seq or t not in full or t - 1 not in full:
                continue
            prob = predict(model, seq[t])
            last, truth = coarse[t - 1], coarse[t]
            ok = np.isfinite(last) & np.isfinite(truth)
            land0 = ok & (last < 0.5)
            pix_model.append(prob[land0]); pix_prox.append(box_mean(last, 15)[land0]); pix_y.append(truth[land0] >= 0.5)
            acc_m += int(((prob >= 0.5) == (truth >= 0.5))[ok].sum()); acc_p += int(((last >= 0.5) == (truth >= 0.5))[ok].sum())
            n_pix += int(ok.sum())
            # predicted mask back on the 10 m grid for transect measurement
            up = np.repeat(np.repeat(prob, AGG, 0), AGG, 1)
            codes = np.zeros(full[t].shape, np.uint8)
            hh, ww = up.shape
            valid10 = full[t - 1][:hh, :ww] > 0
            codes[:hh, :ww][valid10] = np.where(up[valid10] >= 0.5, 2, 1)
            for tr in transects:
                hist = []
                for y in range(t - 1 - bjl.TRAIN_YEARS + 1, t):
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
                bank.append({"pilot": pilot, "target": t, "obs": obs, "last": vals[-1], "half": vals[-1] + 0.5 * rate * lead,
                             "unet": pred, "max3": max(moves[-3:]) if moves else 0.0})
    pm, pp, py = np.concatenate(pix_model), np.concatenate(pix_prox), np.concatenate(pix_y)
    res = {"training_sequences": len(train_set), "test_years": f"{TEST.start}-{TEST.stop - 1}",
           "pixel": {"erosion_events": int(py.sum()), "land_pixels": int(py.size),
                     "auc_unet": auc(pm, py), "auc_proximity_baseline": auc(pp, py),
                     "accuracy_unet_pct": round(acc_m / max(n_pix, 1) * 100, 2), "accuracy_no_change_pct": round(acc_p / max(n_pix, 1) * 100, 2)}}
    if bank:
        b = {k: np.array([r[k] for r in bank]) for k in ("obs", "last", "half", "unet", "max3")}
        ev = (b["obs"] - b["last"]) > 50
        d = np.abs(b["obs"] - b["half"]) - np.abs(b["obs"] - b["unet"])
        rng = np.random.default_rng(0); boots = [float(np.mean(rng.choice(d, len(d)))) for _ in range(2000)]
        res["banks"] = {"cases": len(bank), "mae_no_change_m": round(float(np.mean(np.abs(b["obs"] - b["last"]))), 1),
                        "mae_half_trend_m": round(float(np.mean(np.abs(b["obs"] - b["half"]))), 1),
                        "mae_unet_m": round(float(np.mean(np.abs(b["obs"] - b["unet"]))), 1),
                        "gain_unet_vs_half_trend_m": round(float(d.mean()), 1),
                        "gain_95ci_m": [round(float(np.percentile(boots, 2.5)), 1), round(float(np.percentile(boots, 97.5)), 1)],
                        "big_retreats": int(ev.sum()), "risk_auc_unet": auc(b["unet"] - b["last"], ev), "risk_auc_max3": auc(b["max3"], ev),
                        "risk_auc_half_trend": auc(b["half"] - b["last"], ev)}
    (OUT / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))
    px_ = res["pixel"]; bk = res.get("banks", {})
    L = ["# Pilot: 2D water-mask forecasting (JamUNet-style) on the Jamuna", "",
         "*Generated by `scripts/jamunet_pilot.py`.* A small U-Net sees four consecutive post-monsoon water masks (30 m) of "
         "Sariakandi and Kazipur and predicts the next year's mask. Trained on targets up to 2014; tested on 2015–2025.", "",
         "## Pixels (test years)", "",
         f"- Erosion events (land → water): {px_['erosion_events']:,} of {px_['land_pixels']:,} land pixels. "
         f"AUC: U-Net **{px_['auc_unet']}**, proximity baseline (water within ~450 m) {px_['auc_proximity_baseline']}.",
         f"- All pixels right: U-Net {px_['accuracy_unet_pct']}%, no change {px_['accuracy_no_change_pct']}%.", "",
         "## Banks (same transects and years as the 1D forecasts)", ""]
    if bk:
        L += [f"| Forecast | Mean absolute error ({bk['cases']} cases) |", "|---|---|",
              f"| No change | {bk['mae_no_change_m']} m |", f"| Half-trend (the app) | {bk['mae_half_trend_m']} m |",
              f"| U-Net | {bk['mae_unet_m']} m |", "",
              f"U-Net vs half-trend: {bk['gain_unet_vs_half_trend_m']} m (95% CI {bk['gain_95ci_m'][0]} to {bk['gain_95ci_m'][1]}).", "",
              f"Erosion risk (retreat > 50 m, {bk['big_retreats']} cases) AUC: U-Net {bk['risk_auc_unet']}, 3-year maximum {bk['risk_auc_max3']}, "
              f"half-trend {bk['risk_auc_half_trend']}.", ""]
    REPORT.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
