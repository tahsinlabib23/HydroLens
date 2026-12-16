# Bilingual Multi-Zoom Place Labels

*Builder:* `scripts/build_place_labels.py`  
*Outputs:* `.data/reference/place_labels.json` and `.data/reference/place_labels.json.gz`  
*Endpoint:* `GET /api/v1/basemap/place-labels`

## Data Sources & Licences

- **OpenStreetMap places (`.data/reference/osm/bangladesh-latest.osm.pbf`):** Populated place and administrative nodes (`city`, `town`, `village`, `suburb`, `division`, `district`, `upazila`, `union`) with `name`, `name:en`, `name:bn`, and `population` tags. Licensed under **OpenStreetMap Open Database License (ODbL)** — attribution is shown in the map engine's attribution bar.
- **geoBoundaries Bangladesh boundaries:**
  - `.data/reference/admin_boundaries/bangladesh_adm3_simplified.geojson` (`544` ADM3 upazilas).
  - `.data/reference/admin_boundaries/bangladesh_adm4_pilots.geojson` (`97` pilot ADM4 unions).
  - Licensed under **CC BY 3.0 IGO** (attribution shown in the map bar).

OSM `hamlet` nodes are dropped to keep the bundle compact (`< 3 MB` gzipped), and same-name duplicates within `1 km` are merged while preserving the highest-ranked record and any available Bangla name.

## Zoom Tiers & Rendering Rules

Implemented in `bangladesh-map.js` (`CanalWatchMap._renderPlaceLabels`):

| Kind | Zoom range | Styling & behaviour |
|---|---|---|
| `river` | All zooms | Italic serif/sans cyan with halo (`Padma (Ganges)` in EN, `পদ্মা` in BN) |
| `sea` | `< 10.5` | Italic slate-teal label (`Bay of Bengal` / `বঙ্গোপসাগর`, `Sundarbans` / `সুন্দরবন`) |
| `division` | `< 8.6` | Bold 13 px (`Inter Variable`, `Noto Sans Bengali`) |
| `district` | `6.5 – 11.5` | Bold 12 px |
| `city` | `7.2 – 13.5` | Bold 12 px with marker dot |
| `upazila` | `8.8 – 13.5` | Semibold 11.5 px |
| `town` | `>= 10.8` | Semibold 11.5 px with marker dot |
| `union` / `suburb` | `>= 11.2` | Semibold 11 px |
| `village` | `>= 13.0` | Medium 11 px with marker dot |

- **Language switching:** `map.setLanguage('en' | 'bn')` (wired to the `বাংলা / English` toggle in `BangladeshMap.tsx`) switches labels to `name_bn` with automatic fallback to `name_en` when Bangla is absent.
- **Performance & legibility:** Viewport lon/lat culling runs before projection and `measureText`, greedy bounding-box collision checks prevent overlaps (prioritized by `rank`), minimum font size is `11 px` with `3.2 px` light halos, and dense place labels pause while dragging/zooming and redraw immediately on release.

## Rebuilding

```powershell
.\.venv\Scripts\python.exe scripts/build_place_labels.py
```

## Update 2026-12-17: full coverage

| Kind | Labels | With Bangla |
|---|---|---|
| Division | 8 | 8 |
| District | 64 (was 31) | 64 |
| Upazila | 547 | 382 (was 309) |
| Union | 5,116 (was 91 pilot) | 1,014 |
| City / town | 69 / 416 | all |

- **Districts:** all 64 come from the nationwide union file (`.data/reference/bamis_admin/bangladesh_union_bounds.json`): its unions are merged per district, and the label sits at a point inside the district. Old GADM spellings are changed to current ones (Bogra→Bogura, Comilla→Cumilla, Jessore→Jashore and so on). Bangla names are fixed in `DISTRICT_BN`.
- **Unions:** every union in that file is labelled. Bangla comes from a same-name OSM place within 6 km, or from OSM union boundaries when all of them agree on one spelling. About 4 in 5 unions still have no Bangla name, so in Bangla mode those show in English.
- **Upazila Bangla:** taken from OSM admin boundaries (levels 6–7), only when every boundary with that English name has the same Bangla spelling. The words "উপজেলা" and "ইউনিয়ন" are dropped from names to match the English labels.
- **Bad Bangla:** any `name_bn` without Bangla letters is removed.
- **Repeated names:** the map draws a name at most once within about 280 px. From zoom 11.2, towns and unions are drawn before upazila centres, so "Kazipur" appears at the town rather than in the river.
- **Caching:** the endpoint sends an ETag with `no-cache`, so a rebuilt file shows on the next page load. The server also reloads its in-memory copy when the file changes.
- **Licence:** the union file is GADM-based, which means free for non-commercial use with no redistribution of the boundaries. Only label points made from it are served, not the shapes. Check this before any commercial or government deployment; the alternative is HDX/BBS COD-AB ADM4 boundaries (CC BY-IGO).
