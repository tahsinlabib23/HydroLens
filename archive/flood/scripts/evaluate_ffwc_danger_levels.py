"""Check the flood model's GloFAS "2-year flood" (RP2) trigger against FFWC danger-level crossings.

FFWC annual flood reports (2010-2021, .data/reference/ffwc_annual_reports/annualYYYY.pdf) list,
for every gauge, the danger level (DL), the year's peak water level and the number of days the
river stayed above DL. That is real gauge ground truth, unlike the reanalysis-vs-reanalysis
evaluations elsewhere.

For each station that has a GloFAS v4 reanalysis series cached by scripts/evaluate_flood_daily.py:

1. RP2 as used by the app (leave-one-year-out percentile of annual maxima): in how many years
   did GloFAS reach RP2 when FFWC recorded a DL crossing (hits, misses, false alarms, CSI), and
   does the number of days above RP2 track the number of days above DL (Spearman)?
2. A per-station "danger-level-equivalent" discharge: the threshold that best reproduces FFWC's
   days above DL, chosen on the other years only (leave-one-year-out), then scored on the held-out
   year. If it beats RP2, the app should use it as the danger trigger.

Writes .data/research/ffwc_danger/{station_years.csv,summary.json} and
docs/guides/ffwc-danger-level-check.md.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings  # noqa: E402

PDF_DIR = settings.DATA_DIR / "reference" / "ffwc_annual_reports"
RAW_DIR = settings.DATA_DIR / "research" / "flood_daily" / "raw"
OUT_DIR = settings.DATA_DIR / "research" / "ffwc_danger"
REPORT_MD = ROOT / "docs" / "guides" / "ffwc-danger-level-check.md"
# FFWC station keyword -> GloFAS cache name (evaluate_flood_daily.py probe points)
STATIONS = {
    "Sariakandi": "sariakandi", "Kazipur": "kazipur", "Bahadurabad": "bahadurabad_jamuna",
    "Goalundo": "goalundo_padma", "Dalia": "dalia_teesta", "Sylhet": "sylhet_surma",
    "Sunamganj": "sunamganj_surma", "Sherpur": "sherpur_kushiyara", "Bhairab": "bhairab_meghna",
}
SEASON = ("04-01", "11-30")  # FFWC monsoon reporting season (Apr-Oct, with margin)
NUM = r"-?\d+(?:\.\d+)?"


def _tokens(rest: str) -> list[str]:
    return [t.strip("*") for t in rest.split() if re.fullmatch(r"\*?(" + NUM + r"|-|NA)\*?", t)]


def parse_reports() -> list[dict[str, Any]]:
    import pdfplumber
    raw: list[tuple[str, int, list[str]]] = []
    for pdf in sorted(PDF_DIR.glob("annual*.pdf")):
        year = int(pdf.stem[-4:])
        with pdfplumber.open(pdf) as doc:
            for page in doc.pages:
                text = page.extract_text() or ""
                if "danger" not in text.lower():
                    continue
                for line in text.splitlines():
                    if "(" in line:  # historic-record tables carry dates in brackets
                        continue
                    for key in STATIONS:
                        m = re.search(r"\*?" + key + r"\w*\s+(.*)$", line)
                        if m:
                            toks = _tokens(m.group(1))
                            # the pre-monsoon table has 9 values per row; the monsoon table at most 8
                            if 4 <= len(toks) <= 8 and re.fullmatch(NUM, toks[0]) and re.fullmatch(NUM, toks[1]):
                                raw.append((key, year, toks))
    # the main monsoon table is "record max, DL, peak, peak(prev), peak(ref), days, days(prev), days(ref)";
    # other tables (pre-monsoon, forecast lead) differ, so keep rows whose 2nd value is the station's usual DL
    dl_votes: dict[str, dict[float, int]] = {}
    for key, _, t in raw:
        dl_votes.setdefault(key, {}).setdefault(float(t[1]), 0)
        dl_votes[key][float(t[1])] += 1
    rows: dict[tuple[str, int], dict[str, Any]] = {}
    for key, year, t in raw:
        rec_max, dl = float(t[0]), float(t[1])
        common = max(dl_votes[key].values())
        if dl_votes[key][dl] < 2 and dl_votes[key][dl] < common:  # one-off value: not the DL column
            continue
        if rec_max < dl or not re.fullmatch(NUM, t[2]):
            continue
        peak = float(t[2])
        if abs(peak - dl) > 4:
            continue
        # days: 6th token in the full layout; short rows ("max DL peak days") put it 4th
        days_tok = t[5] if len(t) >= 6 else t[3]
        if days_tok in ("-", "NA"):
            days = 0 if peak < dl else None
        else:
            days = int(float(days_tok))
            if peak < dl and days > 0:  # inconsistent row: trust the peak
                days = 0
        if days is None or (key, year) in rows:
            continue
        rows[(key, year)] = {"station": key, "year": year, "danger_level_m": dl, "peak_m": peak,
                             "days_above_dl": days, "crossed": peak >= dl}
    return sorted(rows.values(), key=lambda r: (r["station"], r["year"]))


def _load_q(name: str) -> dict[str, float]:
    path = RAW_DIR / f"glofas_{name}.json"
    d = json.loads(path.read_text(encoding="utf-8"))
    return {k: float(v) for k, v in d.items() if v is not None}


def _season_days(q: dict[str, float], year: int) -> np.ndarray:
    lo, hi = f"{year}-{SEASON[0]}", f"{year}-{SEASON[1]}"
    return np.asarray([v for d, v in sorted(q.items()) if lo <= d <= hi], dtype=np.float64)


def _rp2_loyo(q: dict[str, float], year: int) -> float:
    by_year: dict[int, list[float]] = {}
    for d, v in q.items():
        by_year.setdefault(int(d[:4]), []).append(v)
    am = [max(v) for y, v in by_year.items() if y != year and len(v) >= 300]
    return float(np.percentile(am, 50))


def _spearman(a: list[float], b: list[float]) -> float | None:
    if len(a) < 4 or len(set(a)) < 2 or len(set(b)) < 2:
        return None
    ra = np.argsort(np.argsort(a)).astype(float)
    rb = np.argsort(np.argsort(b)).astype(float)
    return float(np.corrcoef(ra, rb)[0, 1])


def _contingency(pred: list[bool], obs: list[bool]) -> dict[str, Any]:
    h = sum(p and o for p, o in zip(pred, obs))
    m = sum((not p) and o for p, o in zip(pred, obs))
    f = sum(p and (not o) for p, o in zip(pred, obs))
    cn = sum((not p) and (not o) for p, o in zip(pred, obs))
    return {"hits": h, "misses": m, "false_alarms": f, "correct_negatives": cn,
            "csi": round(h / (h + m + f), 3) if h + m + f else None,
            "pod": round(h / (h + m), 3) if h + m else None}


def evaluate(rows: list[dict[str, Any]]) -> dict[str, Any]:
    per_station: dict[str, Any] = {}
    all_rp2_pred, all_dle_pred, all_obs = [], [], []
    all_err_rp2, all_err_dle = [], []
    for key, name in STATIONS.items():
        srows = [r for r in rows if r["station"] == key]
        if not srows or not (RAW_DIR / f"glofas_{name}.json").is_file():
            continue
        q = _load_q(name)
        srows = [r for r in srows if len(_season_days(q, r["year"])) > 150]
        if len(srows) < 4:
            continue
        season = {r["year"]: _season_days(q, r["year"]) for r in srows}
        obs_days = {r["year"]: r["days_above_dl"] for r in srows}
        # candidate thresholds as multiples of each year's LOYO RP2 (scale-free across years)
        mults = np.round(np.arange(0.50, 1.61, 0.02), 2)
        out_rows = []
        for r in srows:
            y = r["year"]
            rp2 = _rp2_loyo(q, y)
            d_rp2 = int((season[y] >= rp2).sum())
            # choose the multiple on the other years only
            others = [o for o in srows if o["year"] != y]
            def loss(mu: float) -> float:
                return float(np.mean([abs(int((season[o["year"]] >= mu * _rp2_loyo(q, o["year"])).sum())
                                          - obs_days[o["year"]]) for o in others]))
            best = min(mults, key=loss)
            d_dle = int((season[y] >= best * rp2).sum())
            out_rows.append({"year": y, "ffwc_days_above_dl": obs_days[y], "ffwc_crossed": r["crossed"],
                             "glofas_days_above_rp2": d_rp2, "dl_equiv_multiple_of_rp2": float(best),
                             "glofas_days_above_dl_equiv": d_dle, "season_peak_over_rp2": round(float(season[y].max() / rp2), 3)})
        obs = [o["ffwc_days_above_dl"] > 0 for o in out_rows]
        p_rp2 = [o["glofas_days_above_rp2"] > 0 for o in out_rows]
        p_dle = [o["glofas_days_above_dl_equiv"] > 0 for o in out_rows]
        e_rp2 = [abs(o["glofas_days_above_rp2"] - o["ffwc_days_above_dl"]) for o in out_rows]
        e_dle = [abs(o["glofas_days_above_dl_equiv"] - o["ffwc_days_above_dl"]) for o in out_rows]
        full_mult = min(mults, key=lambda mu: float(np.mean([abs(int((season[o["year"]] >= mu * _rp2_loyo(q, o["year"])).sum())
                                                                 - obs_days[o["year"]]) for o in srows])))
        per_station[key] = {
            "glofas_series": name, "years": len(out_rows),
            "danger_level_m": srows[-1]["danger_level_m"],
            "years_ffwc_crossed": sum(obs),
            "rp2": {**_contingency(p_rp2, obs), "days_mae": round(float(np.mean(e_rp2)), 1),
                    "days_spearman": _r(_spearman([o["glofas_days_above_rp2"] for o in out_rows],
                                                  [o["ffwc_days_above_dl"] for o in out_rows]))},
            "dl_equivalent_loyo": {**_contingency(p_dle, obs), "days_mae": round(float(np.mean(e_dle)), 1)},
            "peak_rank_spearman": _r(_spearman([o["season_peak_over_rp2"] for o in out_rows],
                                               [r["peak_m"] for r in srows])),
            "dl_equiv_multiple_of_rp2_all_years": float(full_mult),
            "by_year": out_rows,
        }
        all_rp2_pred += p_rp2; all_dle_pred += p_dle; all_obs += obs
        all_err_rp2 += e_rp2; all_err_dle += e_dle
    rng = np.random.default_rng(0)
    diff = np.asarray(all_err_rp2, float) - np.asarray(all_err_dle, float)
    boots = [float(np.mean(rng.choice(diff, len(diff)))) for _ in range(2000)] if len(diff) else [0.0]
    return {
        "station_years": len(all_obs),
        "pooled": {"rp2": {**_contingency(all_rp2_pred, all_obs), "days_mae": round(float(np.mean(all_err_rp2)), 1)},
                   "dl_equivalent_loyo": {**_contingency(all_dle_pred, all_obs), "days_mae": round(float(np.mean(all_err_dle)), 1)},
                   "days_mae_gain": round(float(diff.mean()), 2),
                   "days_mae_gain_95ci": [round(float(np.percentile(boots, 2.5)), 2), round(float(np.percentile(boots, 97.5)), 2)]},
        "stations": per_station,
    }


def _r(v: float | None) -> float | None:
    return None if v is None else round(v, 2)


def write_report(rows: list[dict[str, Any]], res: dict[str, Any]) -> None:
    p = res["pooled"]
    lines = [
        "# Flood trigger vs FFWC danger levels (gauge ground truth)", "",
        "FFWC annual reports 2010–2021 give each gauge's danger level (DL) and how many days the river stayed above it. "
        "This checks the app's GloFAS 2-year-flood (RP2) trigger against those real crossings, station by station "
        "(`scripts/evaluate_ffwc_danger_levels.py`). GloFAS is reanalysis discharge at the nearest main-channel cell; "
        "FFWC is measured water level, so some mismatch is expected.", "",
        f"Station-years scored: **{res['station_years']}**.", "",
        "| Trigger | Hits | Misses | False alarms | Correct no | CSI | Days-above error |",
        "|---|---|---|---|---|---|---|",
    ]
    for label, k in (("RP2 (app today)", "rp2"), ("DL-equivalent (held-out years)", "dl_equivalent_loyo")):
        c = p[k]
        lines.append(f"| {label} | {c['hits']} | {c['misses']} | {c['false_alarms']} | {c['correct_negatives']} | {c['csi']} | {c['days_mae']} d |")
    lines += ["", f"Days-above error gain from the DL-equivalent: {p['days_mae_gain']} d "
              f"(95% CI {p['days_mae_gain_95ci'][0]} to {p['days_mae_gain_95ci'][1]}).", "",
              "| Station | DL (m PWD) | Years | Years above DL | RP2 hits/misses/false | RP2 days error | Days rank corr. | Peak rank corr. | DL ≈ × RP2 | DL-equiv. days error |",
              "|---|---|---|---|---|---|---|---|---|---|"]
    for key, s in res["stations"].items():
        r = s["rp2"]
        lines.append(f"| {key} | {s['danger_level_m']} | {s['years']} | {s['years_ffwc_crossed']} | {r['hits']}/{r['misses']}/{r['false_alarms']} | "
                     f"{r['days_mae']} d | {r['days_spearman']} | {s['peak_rank_spearman']} | {s['dl_equiv_multiple_of_rp2_all_years']} | "
                     f"{s['dl_equivalent_loyo']['days_mae']} d |")
    lines += ["", "*Days rank corr.*: Spearman correlation between GloFAS days above RP2 and FFWC days above DL across years. "
              "*Peak rank corr.*: GloFAS season peak vs FFWC peak water level. *DL ≈ × RP2*: the discharge, as a multiple of RP2, "
              "that best reproduces FFWC's days above DL over all years.", ""]
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = parse_reports()
    with (OUT_DIR / "station_years.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    print(f"parsed {len(rows)} station-years from FFWC reports", flush=True)
    res = evaluate(rows)
    (OUT_DIR / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    write_report(rows, res)
    print(json.dumps({"pooled": res["pooled"], **{k: {kk: v[kk] for kk in ("years", "years_ffwc_crossed", "rp2", "dl_equivalent_loyo",
                                                                          "dl_equiv_multiple_of_rp2_all_years", "peak_rank_spearman")}
                                                    for k, v in res["stations"].items()}}, indent=1))


if __name__ == "__main__":
    main()
