"""Write a self-contained HTML labeling page for the canal hand-label kit.

Reads artifacts/canal-label-kit/canal_label_sheet.csv (no model hints) and writes
artifacts/canal-label-kit/canal_labeler.html. Open the page in a browser (double-click):
each point has links to Copernicus Browser Sentinel-2 views at the before and after
dates, plus Google Maps satellite. Labels save in the browser as you go; "Export CSV"
downloads a filled sheet with the same columns, which `build_canal_label_kit.py score`
reads.
"""
from __future__ import annotations

import argparse
import csv
import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KIT_DIR = ROOT / "artifacts" / "canal-label-kit"
WINDOW_DAYS = 10  # Sentinel-2 revisit is 5 days; a 10-day window usually has a clear scene


def copernicus_url(lat: float, lon: float, day: str, zoom: int = 16) -> str:
    d = date.fromisoformat(day)
    start = (d - timedelta(days=WINDOW_DAYS)).isoformat()
    end = (d + timedelta(days=WINDOW_DAYS)).isoformat()
    return ("https://browser.dataspace.copernicus.eu/?zoom={z}&lat={lat}&lng={lon}&themeId=DEFAULT-THEME"
            "&datasetId=S2_L2A_CDAS&fromTime={s}T00%3A00%3A00.000Z&toTime={e}T23%3A59%3A59.999Z"
            "&layerId=1_TRUE_COLOR").format(z=zoom, lat=lat, lon=lon, s=start, e=end)


def google_url(lat: float, lon: float) -> str:
    return f"https://www.google.com/maps/@{lat},{lon},250m/data=!3m1!1e3"


def mapillary_url(lat: float, lon: float) -> str:
    """Street-level photos (bridges, banks); opening the web viewer needs no token."""
    return f"https://www.mapillary.com/app/?lat={lat}&lng={lon}&z=17"


def oam_url(lat: float, lon: float) -> str:
    return f"https://map.openaerialmap.org/#/{lon},{lat},18"


OAM_CACHE = KIT_DIR / "oam_coverage.json"


def oam_images(bbox: list[float]) -> list[dict]:
    """OpenAerialMap (CC BY 4.0) images whose footprint intersects bbox [w, s, e, n]: date, resolution, footprint."""
    import httpx
    out, page = [], 1
    while page <= 10:
        r = httpx.get("https://api.openaerialmap.org/meta", params={"bbox": ",".join(f"{v:.5f}" for v in bbox),
                                                                   "limit": 100, "page": page}, timeout=60)
        r.raise_for_status()
        res = r.json().get("results", [])
        for it in res:
            fp = (it.get("geojson") or {})
            if fp.get("type") in ("Polygon", "MultiPolygon"):
                out.append({"date": str(it.get("acquisition_start") or "")[:10], "title": it.get("title"),
                            "provider": it.get("provider"), "platform": it.get("platform"),
                            "gsd_m": (it.get("properties") or {}).get("resolution_in_meters"), "footprint": fp})
        if len(res) < 100:
            break
        page += 1
    return out


def attach_oam(rows: list[dict[str, str]], refresh: bool = False) -> dict[str, int]:
    """Mark each point with the OpenAerialMap images covering it (cached per site in OAM_CACHE)."""
    from shapely.geometry import Point, shape
    cache = {} if refresh or not OAM_CACHE.is_file() else json.loads(OAM_CACHE.read_text(encoding="utf-8"))
    by_site: dict[str, list[dict[str, str]]] = {}
    for r in rows:
        by_site.setdefault(r["site"], []).append(r)
    covered = {}
    for site, rs in by_site.items():
        if site not in cache:
            lons, lats = [float(r["longitude"]) for r in rs], [float(r["latitude"]) for r in rs]
            try:
                cache[site] = oam_images([min(lons) - 0.01, min(lats) - 0.01, max(lons) + 0.01, max(lats) + 0.01])
            except Exception as exc:  # offline: no drone column, the rest of the page still works
                print(f"  OpenAerialMap lookup failed for {site}: {type(exc).__name__}")
                cache[site] = None
        imgs = [(im, shape(im["footprint"])) for im in (cache[site] or [])]
        n = 0
        for r in rs:
            pt = Point(float(r["longitude"]), float(r["latitude"]))
            hits = sorted((im for im, g in imgs if g.contains(pt)), key=lambda im: im["date"], reverse=True)
            r["_oam"] = [{"date": im["date"], "gsd_cm": round(float(im["gsd_m"]) * 100, 1) if im.get("gsd_m") else None,
                          "provider": im.get("provider") or ""} for im in hits[:3]]
            n += bool(hits)
        covered[site] = n
    OAM_CACHE.parent.mkdir(parents=True, exist_ok=True)
    OAM_CACHE.write_text(json.dumps(cache), encoding="utf-8")
    return covered


def build_rows(sheet: Path, with_oam: bool = True) -> tuple[list[str], list[dict[str, str]]]:
    with sheet.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fields = list(reader.fieldnames or [])
        rows = list(reader)
    for r in rows:
        lat, lon = float(r["latitude"]), float(r["longitude"])
        r["_before_url"] = copernicus_url(lat, lon, r["before_date"])
        r["_after_url"] = copernicus_url(lat, lon, r["after_date"])
        r["_google_url"] = google_url(lat, lon)
        r["_mapillary_url"] = mapillary_url(lat, lon)
        r["_oam_url"] = oam_url(lat, lon)
        r["_oam"] = []
    if with_oam:
        covered = attach_oam(rows)
        print("OpenAerialMap coverage (points with drone/aerial imagery): "
              + ", ".join(f"{s}: {n}" for s, n in sorted(covered.items(), key=lambda kv: -kv[1]) if n) or "none")
    return fields, rows


PAGE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Canal labeler</title>
<style>
body{font:14px system-ui,sans-serif;margin:0;color:#1f2933;background:#f7f8fa}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #d9dee5;padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;z-index:1}
h1{font-size:16px;margin:0}
.prog{font-weight:600}
button{font:inherit;padding:6px 12px;border:1px solid #9aa5b1;border-radius:6px;background:#fff;cursor:pointer}
button.primary{background:#1f6feb;color:#fff;border-color:#1f6feb}
table{border-collapse:collapse;width:100%}
th,td{padding:6px 8px;border-bottom:1px solid #e4e7eb;text-align:left;vertical-align:middle}
th{background:#eef1f4;position:sticky;top:53px}
tr.done{background:#eef8f0}
td.links a{margin-right:8px}
a.drone{color:#0b7a3e;font-weight:600}
select,input{font:inherit;padding:3px}
input.notes{width:180px}
.help{font-size:12px;color:#52606d}
</style></head><body>
<header>
<h1>Canal labeler</h1><span class="prog" id="prog"></span>
<label><input type="checkbox" id="hideDone"> Hide labelled</label>
<button class="primary" id="export">Export CSV</button>
<span class="help">filled = water replaced by earth/building/dumping &middot; choked = covered by vegetation &middot;
clear = open water both dates &middot; unclear = can't tell. Labels save in this browser automatically.
Green "Drone/aerial" links mark points with OpenAerialMap imagery; note its date in Notes, since it rarely matches the scene dates.</span>
<label><input type="checkbox" id="droneOnly"> Only points with drone imagery</label>
</header>
<table><thead><tr><th>#</th><th>Point</th><th>Dates</th><th>Imagery</th><th>Label</th><th>Confidence</th><th>Notes</th></tr></thead>
<tbody id="rows"></tbody></table>
<script>
const FIELDS = __FIELDS__;
const ROWS = __ROWS__;
const KEY = "canal-labels-v1";
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { console.warn("labels will not persist", e); }
for (const r of ROWS) Object.assign(r, saved[r.point_id] || {});
function save(){const o={};for(const r of ROWS){if(r.label||r.confidence||r.notes||r.imagery_used)o[r.point_id]={label:r.label,confidence:r.confidence,notes:r.notes,imagery_used:r.imagery_used};}try{localStorage.setItem(KEY,JSON.stringify(o));}catch(e){}progress();}
function progress(){const n=ROWS.filter(r=>r.label).length;const u=ROWS.filter(r=>["filled","choked","clear"].includes(r.label)).length;document.getElementById("prog").textContent=`${n}/${ROWS.length} labelled (${u} usable; scoring needs 20)`;}
function sel(opts,val){return `<select>${["",...opts].map(o=>`<option${o===val?" selected":""}>${o}</option>`).join("")}</select>`;}
function render(){const hide=document.getElementById("hideDone").checked;const drone=document.getElementById("droneOnly").checked;const tb=document.getElementById("rows");tb.innerHTML="";
ROWS.forEach((r,i)=>{if(hide&&r.label)return;if(drone&&!(r._oam||[]).length)return;const tr=document.createElement("tr");if(r.label)tr.className="done";
tr.innerHTML=`<td>${i+1}</td><td>${r.point_id}<br><span class="help">${r.canal_name||""} ${r.latitude}, ${r.longitude}</span></td>
<td>${r.before_date}<br>${r.after_date}</td>
<td class="links"><a target="_blank" href="${r._before_url}">Before (S2)</a><a target="_blank" href="${r._after_url}">After (S2)</a><a target="_blank" href="${r._google_url}">Google</a><a target="_blank" href="${r._mapillary_url}" title="Street-level photos, e.g. from bridges">Street photos</a>${(r._oam||[]).length?`<br><a target="_blank" class="drone" href="${r._oam_url}" title="OpenAerialMap, CC BY 4.0">Drone/aerial ${r._oam.map(o=>o.date+(o.gsd_cm?" ("+o.gsd_cm+" cm)":"")).join(", ")}</a>`:""}</td>
<td>${sel(["filled","choked","clear","unclear"],r.label||"")}</td><td>${sel(["high","medium","low"],r.confidence||"")}</td>
<td><input class="notes" value="${(r.notes||"").replace(/"/g,"&quot;")}"></td>`;
const [ls,cs]=tr.querySelectorAll("select");const nt=tr.querySelector("input");
ls.onchange=()=>{r.label=ls.value;if(!r.imagery_used)r.imagery_used="copernicus-browser S2 "+r.before_date+" / "+r.after_date;tr.className=r.label?"done":"";save();};
cs.onchange=()=>{r.confidence=cs.value;save();};nt.onchange=()=>{r.notes=nt.value;save();};tb.appendChild(tr);});progress();}
document.getElementById("hideDone").onchange=render;
document.getElementById("droneOnly").onchange=render;
document.getElementById("export").onclick=()=>{const esc=v=>{v=v==null?"":String(v);return /[",\\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;};
const csv=[FIELDS.join(","),...ROWS.map(r=>FIELDS.map(f=>esc(r[f])).join(","))].join("\\r\\n")+"\\r\\n";
const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="canal_label_sheet_filled.csv";a.click();};
render();
</script></body></html>
"""


def write_page(sheet: Path, out: Path, with_oam: bool = True) -> Path:
    fields, rows = build_rows(sheet, with_oam=with_oam)
    html = PAGE.replace("__FIELDS__", json.dumps(fields)).replace("__ROWS__", json.dumps(rows).replace("</", "<\\/"))
    out.write_text(html, encoding="utf-8")
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sheet", type=Path, default=KIT_DIR / "canal_label_sheet.csv")
    ap.add_argument("--out", type=Path, default=KIT_DIR / "canal_labeler.html")
    ap.add_argument("--no-oam", action="store_true", help="Skip the OpenAerialMap coverage lookup (offline).")
    args = ap.parse_args()
    print(f"wrote {write_page(args.sheet, args.out, with_oam=not args.no_oam)}")


if __name__ == "__main__":
    main()
