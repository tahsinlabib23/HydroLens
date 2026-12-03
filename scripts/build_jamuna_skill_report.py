"""Build the public Jamuna evidence report from the local evaluation outputs."""
from __future__ import annotations

import argparse
import hashlib
import html
import json
from pathlib import Path

import numpy as np
from PIL import Image
import rasterio

from backtest_jamuna_banklines import PILOTS, ROOT, settings

REPORT = "https://api.ffwc.gov.bd/assets/annual-reports/annual20.pdf#page=40"
ICIMOD = "https://rds.icimod.org/metadata/957ad7d2-22a5-4ca2-ae18-c2d949ab1c5f"
EVENT = {
    "sariakandi": {"peak_m_pwd": 17.98, "danger_level_m_pwd": 16.70, "days_above_in_monsoon": 55},
    "kazipur": {"peak_m_pwd": 16.47, "danger_level_m_pwd": 15.24, "days_above_in_monsoon": 41},
}
DATES = ("2020-05-26", "2020-07-13", "2020-07-25")
COLORS = np.array([[164, 168, 168], [237, 231, 210], [24, 74, 112], [42, 170, 207], [185, 143, 94]], np.uint8)


def replay(pilot: str, reference: Path, target: Path) -> dict:
    files = {}
    for path in (reference / pilot).glob("*.json"):
        item = json.loads(path.read_text(encoding="utf-8"))
        if item["date"] in DATES:
            if item["date"] in files:
                raise ValueError(f"Multiple scenes for replay date {item['date']} in {pilot}.")
            files[item["date"]] = (item, path.parent / item["filename"])
    masks = {}
    grid = None
    for day in DATES:
        record, path = files[day]
        with rasterio.open(path) as raster:
            if raster.crs is None or not raster.crs.is_projected or raster.crs.linear_units != "metre":
                raise ValueError("Replay masks must be in a projected CRS using metres.")
            current = (raster.crs, raster.transform, raster.shape)
            if grid is not None and grid != current:
                raise ValueError("Replay masks must share the same grid.")
            grid = current
            mask = raster.read(1)
        if record["orbit"] != 114 or record["orbit_state"] != "ascending" or not np.isin(mask, [0, 1, 2]).all():
            raise ValueError("Unexpected radar orbit or classification.")
        masks[day] = mask
    if any(files[day][0]["screen_parameters"] != files[DATES[0]][0]["screen_parameters"] for day in DATES):
        raise ValueError("Replay masks must use identical thresholds.")
    shared = np.logical_and.reduce([mask > 0 for mask in masks.values()])
    pixel_area = abs(grid[1].a * grid[1].e - grid[1].b * grid[1].d) / 1e6
    baseline = masks[DATES[0]] == 2
    counts = {}
    for index, (day, mask) in enumerate(masks.items()):
        water = mask == 2
        codes = np.zeros(mask.shape, dtype=np.uint8)
        codes[shared] = 1
        codes[shared & water & baseline] = 2
        codes[shared & water & ~baseline] = 3
        codes[shared & ~water & baseline] = 4
        counts[day] = {
            "scene": files[day][0]["scene_id"],
            "total_detected_water_km2": round(float((shared & water).sum()) * pixel_area, 2),
            "new_water_relative_to_may_km2": round(float((shared & water & ~baseline).sum()) * pixel_area, 2),
        }
        image = Image.fromarray(COLORS[codes])
        image.thumbnail((480, 380), Image.Resampling.NEAREST)
        image.save(target / f"{pilot}-{index}.png", optimize=True)
    return {
        "published_ffwc_peak_date": "2020-07-17", **EVENT[pilot],
        "shared_valid_km2": round(float(shared.sum()) * pixel_area, 2),
        "shared_coverage_fraction": round(float(shared.mean()), 4),
        "mask_bounds_wgs84": settings.REGIONS[pilot]["bbox"],
        "sar": counts,
    }


def render_flood_skill(pilots: dict) -> str:
    rows = []
    for pilot, leads in pilots.items():
        for lead, metrics in leads.items():
            if not metrics["paired"]:
                rows.append(f"<tr><th>{pilot.title()}</th><td>{lead} h</td><td>0</td>"
                            "<td colspan='4'>Unavailable</td></tr>")
                continue
            miss_rate = metrics["miss_rate"]
            false_alarm_ratio = metrics["false_alarm_ratio"]
            miss_label = f"{miss_rate:.1%}" if miss_rate is not None else "Unavailable"
            false_alarm_label = f"{false_alarm_ratio:.1%}" if false_alarm_ratio is not None else "Unavailable"
            rows.append(f"<tr><th>{pilot.title()}</th><td>{lead} h</td>"
                        f"<td>{metrics['paired']} / {metrics['scheduled']}</td>"
                        f"<td>{metrics['misses']}</td><td>{miss_label}</td>"
                        f"<td>{metrics['false_alarms']}</td><td>{false_alarm_label}</td></tr>")
    if not any(metrics["paired"] for leads in pilots.values() for metrics in leads.values()):
        return ("<p><strong>Missed floods and false alarms are unavailable for both pilots.</strong> "
                "No archived HydroLens forecasts matched to timed gauge observations were available "
                "for scoring at 24, 48 or 72 hours.</p>")
    return ('<div class="scroll"><table><thead><tr><th>Pilot</th><th>Lead</th><th>Paired / scheduled</th>'
            '<th>Missed exceedances</th><th>Miss rate</th><th>False alarms</th><th>False alarm ratio</th>'
            f"</tr></thead><tbody>{''.join(rows)}</tbody></table></div>"
            "<p>Counts apply to station forecast valid times. Missing issues remain in the coverage denominator.</p>")


def render(report: dict) -> str:
    table = []
    figures = []
    for pilot, model in report["erosion"].items():
        e = model["scores"]
        table.append(f"<tr><th>{pilot.title()}</th><td>{e['scored']} / {model['eligible']}</td>"
                     f"<td>{e['no_change_mae_m']:.1f} m</td><td>{e['half_trend_mae_m']:.1f} m</td>"
                     f"<td>{e['recent_trend_mae_m']:.1f} m</td></tr>")
    for pilot, event in report["flood_replay"].items():
        figures.append(f"<h3>{pilot.title()}</h3><p>FFWC reported a July 17 peak of {event['peak_m_pwd']:.2f} m PWD "
                       f"against a danger level of {event['danger_level_m_pwd']:.2f} m PWD. "
                       f"Radar comparison area is {event['shared_valid_km2']:.2f} km².</p>")
        figures.append('<div class="maps">')
        for index, (day, metrics) in enumerate(event["sar"].items()):
            label = f"{day} · {metrics['total_detected_water_km2']:.2f} km² detected water"
            if index:
                label += f" · {metrics['new_water_relative_to_may_km2']:.2f} km² newly wet relative to May"
            figures.append(f'<figure><img src="/forecast-skill/maps/{pilot}-{index}.png" loading="lazy" '
                           f'alt="{html.escape(label)}"><figcaption>{label}</figcaption></figure>')
        figures.append("</div>")
    comparison_section = ""
    if comparison := report.get("icimod_comparison"):
        panels = []
        for pilot, source in comparison["pilots"].items():
            overlap = source["comparisons"]["two_pass_union"]
            caption = (
                f"{pilot.title()} · {overlap['both_maps_km2']:.1f} km² in both maps, "
                f"{overlap['icimod_only_km2']:.1f} km² in ICIMOD only, "
                f"{overlap['hydrolens_only_km2']:.1f} km² in HydroLens only"
            )
            panels.append(f'<figure><img src="/forecast-skill/maps/{pilot}-icimod.png" loading="lazy" '
                          f'alt="{caption}"><figcaption>{caption}</figcaption></figure>')
        comparison_section = (
            '<section><h2>ICIMOD flood footprint comparison</h2>'
            '<p>The combined July 13 and 25 HydroLens footprints are compared with the July ICIMOD map '
            'within the Bangladesh clip. Teal marks shared areas, blue marks ICIMOD only, '
            'orange marks HydroLens only, and gray marks areas outside the comparison.</p>'
            f'<div class="maps">{"".join(panels)}</div>'
            f'<p>{html.escape(comparison["class_note"])}</p>'
            '<p>The two maps may cover different days and both use Sentinel-1. This comparison '
            'measures map overlap. It does not measure forecast misses or false alarms.</p>'
            f'<p>Source: <a href="{ICIMOD}">ICIMOD July 2020 flood extent</a> (CC BY 4.0). '
            'Clipped using geoBoundaries gbOpen (BBS/OCHA ROAP, CC BY 3.0 IGO) and combined with HydroLens masks.</p>'
            '</section>'
        )
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HydroLens · Jamuna forecast evidence</title>
<style>
body{{font:16px/1.55 system-ui,sans-serif;color:#15322c;background:#f5faf8;margin:0}}
main{{max-width:76rem;margin:auto;padding:1.2rem}} h1,h2,h3{{line-height:1.2}} a{{color:#075842}}
section{{background:white;border:1px solid #bfd4cd;padding:1rem;margin:1rem 0;border-radius:.7rem}}
.maps{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}}
figure{{margin:0}} img{{display:block;width:100%;height:auto}} figcaption{{font-size:.9rem}}
table{{border-collapse:collapse;width:100%}} td,th{{text-align:left;padding:.45rem;border-bottom:1px solid #bfd4cd}}
.scroll{{overflow:auto}}
</style></head><body><main>
<a href="/">HydroLens dashboard</a> · <a href="/forecast-skill/data.json">Download results data</a>
<h1>Jamuna forecast evidence</h1><p>Sariakandi and Kazipur · Evidence release {report['as_of']}</p>
<section><h2>Flood forecast accuracy</h2>
{render_flood_skill(report["flood_skill"])}
<p>Coverage decision: keep HydroLens flood forecasts experimental and limit evaluation to the two Jamuna pilots.
For official warnings, see <a href="https://ffwc.gov.bd/">Bangladesh FFWC</a>.</p></section>
<section><h2>July 2020 flood replay</h2>
<p>Same-orbit Sentinel-1 water masks before the monsoon peak and on two dates during the event.
Each map covers the same valid pixels within its pilot. North is up.</p>
<p>Dark blue: water also detected in May. Cyan: newly wet relative to May. Brown: wet in May only.
Beige: no water detected on either date. Gray: unobserved.</p>
{''.join(figures)}
<p>Detected changes can include seasonal water or radar classification errors. The maps reconstruct observed conditions and cannot establish forecast accuracy.
Sources: <a href="{REPORT}">BWDB/FFWC Annual Flood Report 2020</a>,
<a href="{ICIMOD}">ICIMOD regional flood extent reference</a>,
<a href="https://planetarycomputer.microsoft.com/dataset/group/sentinel-1">Copernicus Sentinel-1 via Microsoft Planetary Computer</a>.
Radar masks and maps processed by HydroLens.</p></section>
{comparison_section}
<section><h2>Erosion forecast error</h2><p>Average distance from the visually checked outer water edge.
Lower is better. Sample sizes are small and represent observed water edges.</p>
<div class="scroll"><table><thead><tr><th>Pilot</th><th>Scored / eligible</th><th>Bank stays put</th><th>Half trend</th><th>Full trend</th></tr></thead>
<tbody>{''.join(table)}</tbody></table></div>
<p>The forecast trial targeting December 15, 2026 remains pending in this evidence release.</p></section>
</main></body></html>
"""


def build(target: Path, *, as_of: str, flood_scores: Path | None = None,
          icimod_comparison: Path | None = None) -> dict:
    target.mkdir(parents=True, exist_ok=True)
    report = {
        "as_of": as_of,
        "flood_skill": {
            pilot: {str(lead): {"status": "unavailable", "paired": 0, "misses": None, "false_alarms": None}
                    for lead in (24, 48, 72)} for pilot in PILOTS
        },
        "flood_replay": {}, "erosion": {},
        "coverage": "Sariakandi and Kazipur research pilots; no forecast expansion supported by this release.",
        "sources": {"ffwc_2020": REPORT, "icimod_reference": ICIMOD},
    }
    if flood_scores is not None:
        raw = flood_scores.read_bytes()
        actual = json.loads(raw)["by_pilot_and_lead_hours"]
        for pilot, leads in actual.items():
            if pilot not in PILOTS or set(leads) != {"24", "48", "72"}:
                raise ValueError("Flood skill metrics must use the Jamuna pilots and supported lead times.")
            for lead, stats in leads.items():
                report["flood_skill"][pilot][lead] = {
                    **stats, "status": "scored" if stats["paired"] else "unavailable",
                }
        report["flood_skill_source_sha256"] = hashlib.sha256(raw).hexdigest()
    if icimod_comparison is not None:
        comparison = json.loads(icimod_comparison.read_text(encoding="utf-8"))
        if set(comparison["pilots"]) != set(PILOTS) or not comparison["class_note"]:
            raise ValueError("The ICIMOD comparison needs both pilots and a class interpretation note.")
        report["icimod_comparison"] = comparison
        for pilot in PILOTS:
            with Image.open(icimod_comparison.parent / f"{pilot}-two_pass_union.png") as image:
                image.thumbnail((560, 440), Image.Resampling.NEAREST)
                image.save(target / f"{pilot}-icimod.png", optimize=True)
    for pilot in PILOTS:
        report["flood_replay"][pilot] = replay(pilot, settings.DATA_DIR / "reference" / "jamuna_flood_replay_2020", target)
        erosion_path = settings.DATA_DIR / "research" / "jamuna_verified_outcomes" / pilot / "summary.json"
        raw = erosion_path.read_bytes()
        evaluation = json.loads(raw)
        report["erosion"][pilot] = {
            "eligible": evaluation["valid_predictions_for_mature_targets"],
            "scores": evaluation["visually_checked_outer_edge_scores"],
            "source_sha256": hashlib.sha256(raw).hexdigest(),
        }
    (target / "data.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    (target / "index.html").write_text(render(report), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "canalwatchai" / "views" / "jamuna_skill")
    parser.add_argument("--as-of", default="2026-12-03")
    parser.add_argument("--flood-scores", type=Path, help="JSON from the archived flood forecast evaluator.")
    parser.add_argument("--icimod-comparison", type=Path, help="comparison.json from the ICIMOD flood comparison.")
    args = parser.parse_args()
    from datetime import date

    release = build(args.output_dir, as_of=date.fromisoformat(args.as_of).isoformat(), flood_scores=args.flood_scores,
                    icimod_comparison=args.icimod_comparison)
    print(json.dumps(release["flood_replay"], indent=2))
