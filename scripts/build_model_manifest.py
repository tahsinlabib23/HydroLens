"""Inventory deployed checkpoints, excluding archived weights and research experiments."""
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / ".data"


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1048576), b""):
            h.update(chunk)
    return h.hexdigest()


# What each checkpoint is for, what its score was measured against, and how it did on real, hand-checked
# examples (where that has been tested). Scores alone mislead: most are against satellite or model labels.
OLDER = {"role": "older version (kept as a fallback)", "tested_against": None, "real_world_check": None}
INFO = {
    "unet_esa_worldcover_v4": {
        "role": "in use: optical land-cover classifier",
        "tested_against": "ESA WorldCover 2021 land-cover maps (general land cover, not canal change)",
        "real_world_check": "509 hand-checked canal points: caught 0 of 32 filled points; any-loss AUC 0.54 "
                            "(docs/guides/unet-hand-label-evaluation.md). Not a canal-filling detector."},
    "unet_sar_monsoon_v3": {
        "role": "in use: radar classifier and cause tagger (plants vs earth fill)",
        "tested_against": "ESA WorldCover 2021 land-cover maps",
        "real_world_check": "Hand-checked canal points: plant-choked AUC 0.80 (user-verified 380) / 0.80 (509); "
                            "filled AUC 0.38, caught 0 of 32 (docs/guides/unet-hand-label-evaluation.md)."},
    "unet_sar_monsoon_pure_v2": {
        "role": "in use: radar-only fallback when there is no cloud-free optical image",
        "tested_against": "ESA WorldCover 2021 land-cover maps",
        "real_world_check": "Hand-checked canal points: plant-choked AUC 0.65, filled 0 of 32 "
                            "(docs/guides/unet-hand-label-evaluation.md)."},
    "unet_change_v1": {
        "role": "older version (early weak-label change model)",
        "tested_against": "weak, rule-made change labels; its mIoU is not comparable with v4",
        "real_world_check": None},
    "canal_fill_gbdt_v3": {
        "role": "in use (experimental): 12-month canal water-shrink outlook",
        "tested_against": "satellite persistence-rule labels (AUC 0.88 = agreement with its own labels)",
        "real_world_check": "81 hand-judged channel points: AUC 0.52 vs still water, 0.45 vs water + fields, "
                            "i.e. no better than a guess for real filling (docs/guides/canal-label-audit-khulna.md). "
                            "Marked experimental in the app."},
    "canal_fill_mlp_v1": {"role": "fallback for the canal outlook if the GBDT is missing",
                          "tested_against": "satellite rule labels", "real_world_check": None},
    "canal_fill_unet_v2": {"role": "experimental alternative canal outlook (not used by the app)",
                           "tested_against": "satellite rule labels", "real_world_check": None},
    "pond_loss_logistic": {
        "version": "v2",
        "role": "in use: pond / wetland water-loss candidates (purple map layer)",
        "tested_against": "hand-checked points at held-out sites",
        "real_world_check": "466 checked points (+90 flagged spots, training only), 26 sites: held-out-site AUC 0.84; 53% of "
                            "flagged spots were real filling or plants (42% on user-checked points only), catching "
                            "about 6 in 10 real changes. v2 adds seasonal-field signals from the year before (Dec 2026)."},
    "unet_deep_production": {
        "version": "deep-v1",
        "role": "in use: riverbank erosion susceptibility map",
        "tested_against": "held-out river reaches, next-year satellite water masks",
        "real_world_check": "Historical satellite only: AUC 0.915-0.928 vs simple methods 0.804-0.852 "
                            "(docs/guides/jamunet-scaleup.md). Not checked on the ground."},
    "unet_production": {
        "version": "v1",
        "role": "older version (replaced by unet_deep_production; kept as a fallback)",
        "tested_against": "held-out river reaches (pilot); scores not saved with this file",
        "real_world_check": None},
}
for _stem in ("unet_esa_worldcover_v1", "unet_esa_worldcover_v2", "unet_esa_worldcover_v3",
              "unet_sar_monsoon_v1", "unet_sar_monsoon_v2"):
    INFO[_stem] = dict(OLDER, tested_against="ESA WorldCover 2021 land-cover maps")


def describe(path):
    metrics = path if path.suffix == ".json" else path.with_suffix(".metrics.json")
    m = json.loads(metrics.read_text(encoding="utf-8")) if metrics.exists() else {}
    scores = {k: m[k] for k in ("encroachment_roc_auc", "precision_at_top10_pct", "loyo_skill") if k in m}
    for k in ("miou", "pixel_accuracy"):
        if k in m.get("test_metrics", {}):
            scores["test_" + k] = m["test_metrics"][k]
    if m.get("honest_evaluation"):
        scores = {key: {("gbdt_v3" if m.get("use_item4b") and k == "gbdt_v2" else k): v
                        for k, v in value.items()} if isinstance(value, dict) else value
                  for key, value in m["honest_evaluation"].items()}
    if path.stem == "pond_loss_logistic":
        import joblib
        bundle = joblib.load(path)
        scores = bundle["metrics"]
        m["trained_at"] = bundle["trained"]
    if path.stem == "unet_deep_production":
        layer = path.parent / "erosion_probability.geojson"
        if layer.exists():
            scores = json.loads(layer.read_text(encoding="utf-8"))["metadata"]["skill"]
    trained = m.get("trained_at_utc") or m.get("trained_at")
    date = trained or datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()
    match = re.search(r"_v([0-9]+)$", path.stem)
    checksum = digest(path)
    info = INFO.get(path.stem, {})
    return {"file": path.relative_to(DATA).as_posix(),
            "version": info.get("version") or ("v" + match[1] if match else checksum[:12]),
            "role": info.get("role", "unknown"),
            "tested_against": info.get("tested_against"),
            "real_world_check": info.get("real_world_check"),
            "date": date[:10], "date_source": "training" if trained else "file_mtime",
            "scores": scores or None, "sha256": checksum}


def build():
    models = DATA / "models"
    paths = [p for glob in ("*.pt", "*.joblib") for p in models.glob(glob)]
    paths.extend((DATA / "reference/erosion_probability").glob("*.pt"))
    # A migrated v3 checkpoint may still have a byte-identical legacy alias.
    old, new = (models / f"canal_fill_gbdt_v{v}.joblib" for v in (2, 3))
    if old.exists() and new.exists() and digest(old) == digest(new):
        paths.remove(old)
    if not paths:
        raise RuntimeError("No checkpoints installed")
    return [describe(p) for p in sorted(paths)]


if __name__ == "__main__":
    target = ROOT / "model_manifest.json"
    entries = build()
    target.write_text(json.dumps(entries, indent=2, ensure_ascii=False) + chr(10), encoding="utf-8")
    print(len(entries), "checkpoints")
