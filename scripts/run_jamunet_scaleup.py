"""Resumable unattended scale-up for 2D JamUNet erosion forecasting (6 -> 16 reaches).

Phase 1: Backfills 1988-2026 post-monsoon water masks for the 10 new active Jamuna,
         Padma, and Lower Meghna reaches in scripts/build_river_erosion_masks.py.
         Skips any reach whose manifest already has >= 15 masks.
Phase 2: Trains both Stage-2 (2-level, 96 px = 2.9 km patches) and DeepUNet
         (4-level, 192 px = 5.8 km patches) on sariakandi + kazipur + the new
         reaches (targets <= 2014), then evaluates apples-to-apples against the
         exact same 4 held-out reaches (jamuna_sirajganj_hotspots, chandpur_meghna,
         padma_23p62_90p04, haimchar_meghna) and sariakandi/kazipur 2015-2025.

Writes:
  .data/research/jamunet_scaleup/run.log
  .data/research/jamunet_scaleup/unet_stage2_scaled.pt
  .data/research/jamunet_scaleup/unet_deep_scaled.pt
  .data/research/jamunet_scaleup/summary.json
  docs/guides/jamunet-scaleup.md
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import torch

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402
import backfill_sentinel2_multiyr as bs2  # noqa: E402
import build_river_erosion_masks as brem  # noqa: E402
import jamunet_deep_test as jdt  # noqa: E402
import jamunet_pilot as jp  # noqa: E402
import jamunet_stage2 as js  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "jamunet_scaleup"
LOG_FILE = OUT_DIR / "run.log"
REPORT = ROOT / "docs" / "guides" / "jamunet-scaleup.md"

NEW_SITES = [
    "jamuna_chilmari",
    "jamuna_gaibandha",
    "jamuna_bahadurabad",
    "jamuna_chouhali",
    "jamuna_bera",
    "padma_rajbari",
    "padma_munshiganj",
    "padma_shariatpur",
    "meghna_char_bhairabi",
    "meghna_bhola_east",
]
MIN_MASKS_READY = 15


def log(msg: str) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    line = f"[{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}] {msg}"
    print(line, flush=True)
    with LOG_FILE.open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")


def _mask_count(site: str) -> int:
    manifest = brem.LONG_DIR / f"{site}.json"
    if not manifest.is_file():
        return 0
    try:
        data = json.loads(manifest.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return len(data.get("observations") or data.get("scenes") or data.get("masks") or [])
        if isinstance(data, list):
            return len(data)
    except Exception:
        return 0
    return 0


def phase1_backfill() -> list[str]:
    bs2.OUT_DIR = brem.S2_DIR
    bs2.SEASONS = (("post_monsoon", "10-01", "12-31"),)
    bl.S2_DIR, bl.OUT_DIR = brem.S2_DIR, brem.LONG_DIR

    ready: list[str] = []
    for idx, site in enumerate(NEW_SITES, start=1):
        n_existing = _mask_count(site)
        if n_existing >= MIN_MASKS_READY:
            log(f"Phase 1 [{idx}/{len(NEW_SITES)}] SKIP {site} (already has {n_existing} masks)")
            ready.append(site)
            continue

        cfg = {k: v for k, v in brem.SITES[site].items() if k != "transpose"}
        settings.REGIONS[site] = cfg
        log(f"Phase 1 [{idx}/{len(NEW_SITES)}] START {site}: Sentinel-2 2018-2026 + Landsat 1988-2017")
        t0 = time.time()
        try:
            bs2.backfill_pilot(site, cfg)
            recs = bl.backfill(site, range(1988, 2018))
            elapsed = (time.time() - t0) / 60.0
            log(f"Phase 1 [{idx}/{len(NEW_SITES)}] DONE {site}: {len(recs)} total masks in {elapsed:.1f} min")
            if len(recs) >= MIN_MASKS_READY:
                ready.append(site)
            else:
                log(f"Phase 1 WARN {site}: only {len(recs)} masks (< {MIN_MASKS_READY}), excluding from training")
        except Exception as exc:
            elapsed = (time.time() - t0) / 60.0
            log(f"Phase 1 ERROR {site} after {elapsed:.1f} min: {type(exc).__name__}: {exc}")
    return ready


def _eval_all(model: torch.nn.Module, data: dict[str, Any]) -> dict[str, Any]:
    sites_out: dict[str, Any] = {}
    for name, _, _ in js.HELD:
        sites_out[name] = {
            "role": "held-out reach (never trained on)",
            **js.evaluate(model, data[name], range(1995, 2026), set(range(2003, 2026))),
        }
        log(f"  eval held-out {name}: {json.dumps(sites_out[name])}")
    for name, _, _ in js.TRAIN:
        sites_out[name] = {
            "role": "training reach, test years 2015-2025",
            **js.evaluate(model, data[name], range(2015, 2026), set(range(2015, 2026))),
        }
        log(f"  eval time-holdout {name}: {json.dumps(sites_out[name])}")
    return sites_out


def phase2_train_and_eval(ready_new_sites: list[str]) -> dict[str, Any]:
    train_specs = list(js.TRAIN) + [(s, brem.LONG_DIR, bool(brem.SITES[s].get("transpose"))) for s in ready_new_sites]
    log(f"Phase 2 loading {len(train_specs)} train reaches + {len(js.HELD)} held-out reaches")
    data: dict[str, Any] = {}
    usable_train: list[tuple[str, Path, bool]] = []
    for name, root, tr in train_specs:
        try:
            d = js.load(name, root, tr)
            if len(d[2]) >= jp.HIST + 2:
                data[name] = d
                usable_train.append((name, root, tr))
            else:
                log(f"  skip train reach {name}: only {len(d[2])} coarse scenes")
        except Exception as exc:
            log(f"  ERROR loading train reach {name}: {type(exc).__name__}: {exc}")

    for name, root, tr in js.HELD:
        data[name] = js.load(name, root, tr)

    raw_train_set = [s for name, _, _ in usable_train for s in jp.samples(data[name][2], range(1992, jp.TRAIN_MAX + 1))]
    log(f"Phase 2 total training sequences (targets <= {jp.TRAIN_MAX}): {len(raw_train_set)} across {len(usable_train)} reaches")

    # 1. Stage-2 U-Net (2 levels, 96 px = 2.9 km patches)
    base_unet_cls = jp.UNet
    base_patch = jp.PATCH
    base_predict = jp.predict
    base_batch = jp.BATCH
    base_steps = jp.STEPS

    stage2_train = [s for s in raw_train_set if s[1].shape[0] > base_patch and s[1].shape[1] > base_patch]
    log(f"Phase 2a training Stage-2 U-Net ({base_patch} px patches, {len(stage2_train)} sequences)...")
    jp.UNet, jp.PATCH, jp.predict = base_unet_cls, base_patch, base_predict
    jp.BATCH, jp.STEPS = base_batch, max(base_steps, 80)
    t0 = time.time()
    m_stage2 = js.train(stage2_train)
    log(f"Phase 2a Stage-2 trained in {(time.time() - t0) / 60:.1f} min")
    torch.save(m_stage2.state_dict(), OUT_DIR / "unet_stage2_scaled.pt")
    stage2_sites = _eval_all(m_stage2, data)

    # 2. DeepUNet (4 levels, 192 px = 5.8 km patches)
    deep_train = [s for s in raw_train_set if s[1].shape[0] > 192 and s[1].shape[1] > 192]
    log(f"Phase 2b training DeepUNet (192 px patches, {len(deep_train)} sequences)...")
    jp.UNet, jp.PATCH, jp.predict = jdt.DeepUNet, 192, jdt.predict16
    jp.BATCH, jp.STEPS = 8, 80
    t0 = time.time()
    m_deep = js.train(deep_train)
    log(f"Phase 2b DeepUNet trained in {(time.time() - t0) / 60:.1f} min")
    torch.save(m_deep.state_dict(), OUT_DIR / "unet_deep_scaled.pt")
    deep_sites = _eval_all(m_deep, data)

    summary = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "train_reaches": [name for name, _, _ in usable_train],
        "held_out_reaches": [name for name, _, _ in js.HELD],
        "train_sequences": len(raw_train_set),
        "stage2_scaled": {"patch": base_patch, "steps": max(base_steps, 80), "sites": stage2_sites},
        "deep_scaled": {"patch": 192, "steps": 80, "sites": deep_sites},
    }
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    _write_report(summary)
    return summary


def _write_report(summary: dict[str, Any]) -> None:
    baseline_path = settings.DATA_DIR / "research" / "jamunet_stage2" / "summary.json"
    base_sites = json.loads(baseline_path.read_text(encoding="utf-8")).get("sites", {}) if baseline_path.is_file() else {}
    s2_sites = summary["stage2_scaled"]["sites"]
    dp_sites = summary["deep_scaled"]["sites"]

    lines = [
        "# 2D JamUNet Scale-Up: 2 Training Reaches -> " + f"{len(summary['train_reaches'])} Training Reaches",
        "",
        f"*Generated {summary['generated_at_utc']} by `scripts/run_jamunet_scaleup.py`.*",
        "",
        f"Trained on **{len(summary['train_reaches'])} reaches** ({summary['train_sequences']} sequences, targets ≤ {jp.TRAIN_MAX}): "
        + ", ".join(f"`{r}`" for r in summary["train_reaches"]) + ".",
        "Evaluated apples-to-apples on the exact same 4 unseen reaches and 2 time-held-out reaches as `jamunet-stage2.md`.",
        "",
        "| Reach | Role | Pixel AUC: Stage-2 (2 reaches) | Stage-2 (Scaled) | DeepUNet (Scaled) | Bank Error (Half-Trend / S2-Scaled / Deep-Scaled) |",
        "|---|---|---:|---:|---:|---|",
    ]
    for name in [r for r, _, _ in js.HELD] + [r for r, _, _ in js.TRAIN]:
        b0 = base_sites.get(name, {})
        b1 = s2_sites.get(name, {})
        b2 = dp_sites.get(name, {})
        p0 = b0.get("pixel", {}).get("auc_unet")
        p1 = b1.get("pixel", {}).get("auc_unet")
        p2 = b2.get("pixel", {}).get("auc_unet")
        k1 = b1.get("banks") or {}
        k2 = b2.get("banks") or {}
        bank_str = (
            f"{k1.get('mae_half_trend_m')} m / {k1.get('mae_unet_m')} m / {k2.get('mae_unet_m')} m"
            if k1 or k2
            else "—"
        )
        lines.append(
            f"| `{name}` | {b1.get('role', 'eval')} | {p0} | **{p1}** | **{p2}** | {bank_str} |"
        )
    lines.append("")
    REPORT.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    torch.set_num_threads(4)
    log("=== Starting JamUNet 16-Reach Scale-Up ===")
    ready = phase1_backfill()
    log(f"Phase 1 complete: {len(ready)}/{len(NEW_SITES)} new reaches ready: {ready}")
    summary = phase2_train_and_eval(ready)
    log(f"=== JamUNet Scale-Up Complete: {REPORT} ===")


if __name__ == "__main__":
    main()
