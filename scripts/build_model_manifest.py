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
    return {"file": path.relative_to(DATA).as_posix(),
            "version": "v" + match[1] if match else checksum[:12],
            "date": date[:10], "date_source": "training" if trained else "file_mtime",
            "scores": scores or None, "sha256": checksum}


def build():
    models = DATA / "models"
    paths = [p for glob in ("*.pt", "*.joblib", "flood_exceedance*.json") for p in models.glob(glob)]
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
