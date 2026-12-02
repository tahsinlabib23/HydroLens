"""One-command end-to-end CanalWatchAI pipeline:
  1. Verifies local Bangladesh vector basemap & ESA WorldCover 10m clips
  2. Prepares 12-channel U-Net dataset (field_verified if available, else esa_worldcover_10m)
  3. Trains / evaluates PyTorch U-Net if checkpoint missing or --retrain specified
  4. Runs live PyTorch U-Net predictions across all 5 Bangladesh pilots
  5. Runs CharLife JRC bank-shift 90d/1y/3y forecasts for Sariakandi & Kazipur
  6. Writes consolidated prediction report + per-pilot GeoJSONs under artifacts/full-pipeline-predictions/
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import bank_forecast, basemap, ml_classifier, settings
from canalwatchai.database import analyses, engine, observations, regions, row_dict

OUT_DIR = ROOT / "artifacts" / "full-pipeline-predictions"

DEFAULT_JAMUNA_TRANSECTS: dict[str, list[list[float]]] = {
    "sariakandi": [[89.615, 24.865], [89.585, 24.865]],
    "kazipur": [[89.725, 24.650], [89.685, 24.650]],
}


def _run_py(script: str, *args: str) -> None:
    cmd = [sys.executable, str(ROOT / "scripts" / script), *args]
    print(">>>", " ".join(cmd))
    subprocess.run(cmd, check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run full CanalWatchAI data -> training -> 5-pilot prediction pipeline.")
    parser.add_argument("--retrain", action="store_true", help="Force dataset rebuild and U-Net retraining.")
    parser.add_argument("--epochs", type=int, default=15)
    args = parser.parse_args()

    # 1. Ensure self-hosted Bangladesh vector basemap exists
    if not basemap.BASEMAP_PATH.is_file():
        _run_py("build_bangladesh_basemap.py")

    # 2. Ensure ESA WorldCover 10m clips exist for all 5 pilots
    esa_source = settings.DATA_DIR / "reference" / "esa_worldcover" / "source.json"
    if not esa_source.is_file():
        _run_py("download_esa_worldcover.py")

    # 3. Check whether real field_verified labels exist; else use ESA WorldCover 10m pre-training
    with engine.connect() as conn:
        verified_count = len(
            conn.execute(select(observations.c.id).where(observations.c.status == "field_verified")).all()
        )
    use_field = verified_count >= 12
    dataset_dir = settings.DATA_DIR / "datasets" / ("unet_field_v1" if use_field else "unet_esa_worldcover_v1")
    ckpt_path = settings.DATA_DIR / "models" / ("unet_change_v1.pt" if use_field else "unet_esa_worldcover_v1.pt")

    if args.retrain or not ckpt_path.is_file():
        mode = "field_verified" if use_field else "esa_worldcover_10m"
        _run_py("prepare_unet_dataset.py", "--label-mode", mode, "--output-dir", str(dataset_dir), "--max-analyses-per-region", "2")
        _run_py("train_unet.py", "--dataset-dir", str(dataset_dir), "--output-checkpoint", str(ckpt_path), "--epochs", str(args.epochs), "--batch-size", "8", "--base-channels", "24")

    # 4. Run live PyTorch U-Net predictions across all 5 Bangladesh pilots
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pilot_predictions: dict[str, Any] = {}
    with engine.connect() as conn:
        region_rows = {r["id"]: r for r in (row_dict(x) for x in conn.execute(select(regions)).all())}
        for rid in settings.REGIONS:
            a_row = conn.execute(
                select(analyses).where(analyses.c.region_id == rid).order_by(analyses.c.created_at.desc()).limit(1)
            ).first()
            if a_row is None:
                pilot_predictions[rid] = {"status": "no_saved_analysis"}
                continue
            rec = row_dict(a_row)
            rpath = (settings.RESULTS_DIR / rec["after_raster"]).resolve() if rec.get("after_raster") else None
            if not rpath or not rpath.is_file():
                pilot_predictions[rid] = {"status": "raster_missing", "analysis_id": rec["id"]}
                continue
            pred = ml_classifier.predict_analysis(
                analysis_id=rec["id"],
                region_id=rid,
                raster_path=rpath,
                min_probability=0.55,
                engine="unet",
            )
            geojson_out = OUT_DIR / f"{rid}_unet_predictions.geojson"
            geojson_out.write_text(json.dumps(pred["geojson"]), encoding="utf-8")
            pilot_predictions[rid] = {
                "status": "complete",
                "analysis_id": rec["id"],
                "engine_used": pred["engine_used"],
                "model_mode": pred["model_mode"],
                "checkpoint": pred["checkpoint"],
                "best_val_miou": pred["best_val_miou"],
                "sar_features_used": pred["sar_features_used"],
                "feature_count": pred["feature_count"],
                "class_summary": pred["class_summary"],
                "geojson_file": str(geojson_out.relative_to(ROOT).as_posix()),
            }
            cs = pred["class_summary"]
            print(
                f"[U-Net] {rid:14s} · {pred['checkpoint']} · water={cs['open_water']['area_ha']:6.1f} ha · "
                f"bare/built={cs['bare_fill_or_built']['area_ha']:6.1f} ha · "
                f"veg={cs['vegetation_blockage']['area_ha']:6.1f} ha · "
                f"polygons={pred['feature_count']}"
            )

    # 5. Run CharLife JRC bank-shift forecasts for Sariakandi & Kazipur
    bank_forecasts: dict[str, Any] = {}
    for rid, coords in DEFAULT_JAMUNA_TRANSECTS.items():
        if rid not in region_rows:
            continue
        fc = bank_forecast.forecast_transect(region_rows[rid], coords, name=f"{rid} pipeline transect")
        fc_clean = {k: v for k, v in fc.items() if k != "measured"}
        bank_forecasts[rid] = fc_clean
        print(
            f"[Bank Forecast] {rid:11s} · status={fc.get('status')} · "
            f"basis={fc.get('basis_series')} · trend={fc.get('fitted_trend_m_per_year')} m/yr"
        )

    summary = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "field_verified_labels_in_db": verified_count,
        "unet_status": ml_classifier.model_status(),
        "pilot_unet_predictions": pilot_predictions,
        "jamuna_bank_forecasts": bank_forecasts,
    }
    summary_path = OUT_DIR / "summary.json"
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"\nFull pipeline complete. Summary saved to {summary_path}")


if __name__ == "__main__":
    main()
