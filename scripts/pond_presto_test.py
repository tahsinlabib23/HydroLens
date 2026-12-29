"""Does Presto (a small pre-trained transformer for satellite time series) make the pond-loss model better?

Presto (NASA Harvest, MIT licence, github.com/nasaharvest/presto) stays frozen: it turns each point's two years into
128 numbers. Those are cut to 10 (PCA) and given to the same kind of simple model the site uses. Everything, PCA
included, is fitted without the site being scored. Same points and scoring as pond_retrain_compare.py.

What Presto sees, by month (median, up to 24 months from the "before" date):
  saved     NDVI and radar VV/VH: what our saved records hold and Presto accepts directly
  rebuilt   the same plus green/red/near-infrared/short-wave colours worked back from MNDWI, NDVI and NDBI. These
            give only ratios, so green is taken as 0.08 everywhere, blue as green and B12 as 0.7 x B11. A rough stand-in.
  untrained, untrained_rebuilt   controls: the same network with random weights, to see what the training itself adds
Every point is given one location (central Bangladesh), so the site cannot be recognised by its place.

Needs .data/research/presto/{single_file_presto.py,default_model.pt} (3.3 MB) from the address above.
    .venv\\Scripts\\python.exe scripts\\pond_presto_test.py
Writes .data/research/canal_labels/pond_presto_test.json. Changes no model.
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
import types
from datetime import date
from pathlib import Path

os.environ["CUDA_VISIBLE_DEVICES"] = "-1"  # small enough for the processor; must be set before torch loads

import numpy as np  # noqa: E402
import torch  # noqa: E402
from sklearn.decomposition import PCA  # noqa: E402
from sklearn.pipeline import make_pipeline  # noqa: E402
from sklearn.preprocessing import StandardScaler  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import canal_timeseries_test as tst  # noqa: E402
from build_pond_loss_layers import _model  # noqa: E402
from canalwatchai import settings  # noqa: E402
from pond_retrain_compare import boot, fill, load_points, summarize  # noqa: E402

FOLDER = settings.DATA_DIR / "research" / "presto"
PLACE = [[23.8, 90.4]]
GREEN = 0.08
PARTS = 10
VV, VH, B2, B3, B4, B8, B11, B12, NDVI = 0, 1, 2, 3, 4, 8, 10, 11, 16  # columns in Presto's 17-band input


def _repeat(x, pattern, **n):
    """The four uses of einops.repeat in Presto's encoder, so that package need not be installed."""
    return {"d -> b d": lambda: x[None].expand(n["b"], -1),
            "d -> b t d": lambda: x[None, None].expand(n["b"], n["t"], -1),
            "b t -> b t d": lambda: x[..., None].expand(-1, -1, n["d"]),
            "b t d -> (repeat b) t d": lambda: x.repeat(n["repeat"], 1, 1)}[pattern]()


def encoder(trained: bool):
    if "einops" not in sys.modules and importlib.util.find_spec("einops") is None:
        sys.modules["einops"] = types.SimpleNamespace(repeat=_repeat)
    spec = importlib.util.spec_from_file_location("single_file_presto", FOLDER / "single_file_presto.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    torch.manual_seed(7)
    model = module.Presto.construct()
    if trained:
        model.load_state_dict(torch.load(FOLDER / "default_model.pt", map_location="cpu", weights_only=True))
    return model.encoder.eval()


def monthly(ts: dict, meta: dict, rebuilt: bool):
    """(months x 17 values, same-shaped mask with 1 = missing, first calendar month 0-11)"""
    start = date.fromisoformat(meta["before"])
    slot = lambda d: (int(d[:4]) - start.year) * 12 + int(d[5:7]) - start.month  # noqa: E731
    x, mask = np.zeros((24, 17), "float32"), np.ones((24, 17), "float32")

    def put(t, col, v):
        x[t, col], mask[t, col] = v, 0

    for t in range(24):
        s1 = np.array([r[1:3] for r in ts.get("s1", []) if slot(r[0]) == t], float)
        s2 = np.array([r[1:4] for r in ts.get("s2", []) if slot(r[0]) == t], float)
        if len(s1):
            vv, vh = np.median(s1, axis=0)
            put(t, VV, (vv + 25) / 25)
            put(t, VH, (vh + 25) / 25)
        if len(s2):
            mndwi, ndvi, ndbi = np.clip(np.median(s2, axis=0), -0.9, 0.9)
            put(t, NDVI, ndvi)
            if rebuilt:
                swir = GREEN * (1 - mndwi) / (1 + mndwi)
                nir = swir * (1 - ndbi) / (1 + ndbi)
                red = nir * (1 - ndvi) / (1 + ndvi)
                for col, v in ((B2, GREEN), (B3, GREEN), (B4, red), (B8, nir), (B11, swir), (B12, 0.7 * swir)):
                    put(t, col, min(float(v), 1.0))
    return x, mask, start.month - 1


@torch.no_grad()
def describe(enc, records, rebuilt=False) -> np.ndarray:
    out = []
    for ts, meta in records:  # one at a time: Presto wants the same number of gaps in every record of a batch
        x, mask, month = monthly(ts, meta, rebuilt)
        out.append(enc(torch.from_numpy(x)[None], torch.full((1, 24), 9), torch.tensor(PLACE),
                       torch.from_numpy(mask)[None], month, eval_task=True)[0].numpy())
    return np.array(out)


def held_out(y, site, now=None, extra=None) -> np.ndarray:
    p = np.zeros(len(y))
    for s in np.unique(site):
        te = site == s
        parts = [] if now is None else [now]
        if extra is not None:
            cut = make_pipeline(StandardScaler(), PCA(PARTS, whiten=True, random_state=0)).fit(extra[~te])
            parts.append(cut.transform(extra))
        X = np.hstack(parts)
        p[te] = _model().fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    return p


def main() -> None:
    d = load_points()
    y, site, sc = d["y"], d["site"], d["scored"]
    now = fill(d["X"], np.nanmedian(d["X"], axis=0))
    records = {}
    for f in sorted((tst.LAB / "timeseries").glob("*.json")):
        j = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in j["points"].items():
            records.setdefault(vid, (ts, j["meta"]))
    records = [records[v] for v in d["vid"]]
    trained = encoder(True)
    seen = {"saved": describe(trained, records), "rebuilt": describe(trained, records, rebuilt=True),
            "untrained": describe(encoder(False), records),
            "untrained_rebuilt": describe(encoder(False), records, rebuilt=True)}
    logit = lambda p: np.log(np.clip(p, 1e-6, 1 - 1e-6) / (1 - np.clip(p, 1e-6, 1 - 1e-6)))  # noqa: E731
    base = held_out(y, site, now)
    scores = {}
    for name, e in seen.items():
        alone = held_out(y, site, extra=e)
        scores[f"presto_{name}_alone"] = alone
        scores[f"current_plus_presto_{name}"] = held_out(y, site, now, e)
        scores[f"average_of_current_and_presto_{name}"] = logit(base) + logit(alone)
    rep = {"points": int(len(y)), "scored": int(sc.sum()), "real_scored": int(y[sc].sum()),
           "sites": int(len(np.unique(site))), "current": summarize(y[sc], base[sc])}
    for name, s in scores.items():
        rep[name] = {**summarize(y[sc], s[sc]), "vs_current": boot(y[sc], base[sc], s[sc], site[sc])}
    (tst.LAB / "pond_presto_test.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
