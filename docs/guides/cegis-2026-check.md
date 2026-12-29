# CEGIS 2026 erosion forecast on the map, compared with Bank-Risk v3

**Script:** `scripts/build_cegis_2026_sites.py` → `.data/reference/cegis_2026/cegis_2026_sites.geojson`
**API:** `GET /api/v1/reference/cegis-2026/geojson`
**Map layer:** "CEGIS 2026 erosion forecast (official, by upazila)". It is off by default and listed under "What to show".

## Source and its limits

CEGIS publishes a riverbank erosion prediction every year for BWDB. Its 2026 report (web.cegisbd.com) could not be reached from this machine, so the layer is built from bdnews24's report of it ("How much land did Jamuna, Ganges and Padma swallow in five decades?", 7 Oct 2026, https://bdnews24.com/bangladesh/mdn5s98nt1).

**What the source gives:**
- **11 areas:** 7 on the Jamuna, 3 on the Ganges, 1 on the Padma.
- **Jamuna:** Kurigram Sadar; Sundarganj (2 sites); Fulchhari; Raumari; Dewanganj; Kazipur.
- **Ganges:** Daulatpur (Kushtia); Sujanagar (Pabna); and areas covering Ishwardi, Pabna Sadar and Kushtia Sadar.
- **Padma:** Sadarpur (Faridpur).
- **Totals only, not per site:**
  - Jamuna: 460 ha of land and 64 ha of settlement.
  - Ganges: 320 ha and 5 ha.
  - Padma: 135 ha and 4 ha.
  - About 988 ha in all.
- **Threatened facilities:** 2 government primary schools (Gaibandha); 2 mosques (Kurigram); a mosque and a community clinic (Jamalpur); a high school (Kushtia).
- **2025 check reported:**
  - Jamuna: 4 of 5 forecast sites eroded, plus 2 that were not forecast.
  - Padma: all forecast sites eroded.
  - Ganges: all sites eroded, plus 2 that were not forecast.
  - In total, 1,137 ha were lost in 2025.

**Not in the source:** unions, villages, mouzas, which bank, and per-site hectares.

**How each area is drawn:** the source names upazilas only. So each area is the main river (OpenStreetMap main-stem river lines, 6 km either side, plus 2 km beyond the mapped water edge) inside the named upazila's geoBoundaries outline. It means "erosion expected somewhere along this stretch", not a bank line, and both the legend and the popup say so.

## Comparison with Bank-Risk v3 (current strips)

| River | Upazila | v3 strips inside | High or very high | Highest chance of >50 m retreat |
|---|---|---:|---:|---:|
| Jamuna | Fulchhari | 110 | 103 | 70% |
| Jamuna | Dewanganj | 11 | 8 | 73% |
| Jamuna | Sundarganj | 3 | 3 | 49% |
| Jamuna | Kazipur | 3 | 3 | 49% |
| Jamuna | Raumari | 1 | 1 | 32% |
| Jamuna | Kurigram Sadar | 0 | — | not covered |
| Ganges | Daulatpur, Sujanagar, Ishwardi, Pabna Sadar, Kushtia Sadar | 0 | — | not covered |
| Padma | Sadarpur | 0 | — | not covered |

- **Agreement where both look:** 118 of the 128 v3 strips inside CEGIS areas (92%) are rated high or very high. Across all strips the figure is 38% (662 of 1,735). Where both systems cover the river, they point at the same stretches.
- **Coverage gap:** HydroLens has no reach on the Ganges from Kushtia to Pabna, at Kurigram Sadar, or on the Padma at Sadarpur. Those are 7 of the 12 named upazilas.
- **Most high-risk v3 strips lie outside the CEGIS areas** (544 of 662). Two reasons: HydroLens covers the Meghna and other reaches that CEGIS 2026 does not name, and the CEGIS areas are small, named sites.

## Caveats

- **Different seasons:** the v3 strips come from the 2026 dry-season masks and forecast the 2027 season, while CEGIS 2026 forecasts the 2026 season. The comparison shows the same persistent hotspots, not a test of the same forecast.
- **Rough geography:** areas are at upazila level; when CEGIS's own report and maps can be read, replace them with its site outlines.
- **Second-hand figures:** the CEGIS numbers are from a news report, not the report itself.


## Update (17 Dec 2026): Ganges reaches added

Two Ganges reaches now cover all five CEGIS Ganges upazilas (see `ganges-kushtia-pabna.md`). On those reaches, Bank-Risk v3 scored AUC 0.78 even though it was never trained on them.

Overlap in the Ganges upazilas:

| Upazila | Strips | High or very high |
|---|---:|---:|
| Pabna Sadar | 52 | 23 |
| Sujanagar | 20 | 10 |
| Daulatpur | 23 | 5 |
| Ishwardi | 8 | 1 |
| Kushtia Sadar | 23 | 0 |

Agreement is weaker than on the Jamuna. Overall, 157 of the 728 high-risk strips now lie inside a CEGIS 2026 area. Still uncovered: Kurigram Sadar and Sadarpur.

## Update (26 Dec 2026): areas redrawn from OpenStreetMap

The areas no longer use HydroRIVERS (licence). They now follow OpenStreetMap: 6 km either side of the main river's line, plus 2 km beyond its mapped water edge. The edge matters where the Brahmaputra is very wide: at Sundarganj the line runs 5 to 10 km from the bank strips. **These counts replace the ones above.**

| River | Upazila | Strips inside | High or very high | Highest chance of >50 m retreat |
|---|---|---:|---:|---:|
| Jamuna | Fulchhari | 113 | 104 | 70% |
| Jamuna | Kazipur | 52 | 44 | 73% |
| Jamuna | Dewanganj | 11 | 8 | 73% |
| Jamuna | Sundarganj | 7 | 7 | 57% |
| Jamuna | Raumari | 6 | 6 | 44% |
| Ganges | Pabna Sadar | 52 | 23 | 46% |
| Ganges | Sujanagar | 20 | 10 | 42% |
| Ganges | Daulatpur | 23 | 5 | 55% |
| Ganges | Ishwardi | 8 | 1 | 25% |
| Ganges | Kushtia Sadar | 23 | 0 | 19% |

On the Jamuna, 169 of the 189 strips inside the areas (89%) are high or very high. Overall, 208 of the 728 high-risk strips lie inside a CEGIS 2026 area. Kurigram Sadar and Sadarpur are still not covered. One Sundarganj strip (moderate) stays outside, about 2.5 km from the mapped water edge.

Most of the gain over the old count of 157 is Kazipur (3 strips before, 52 now), where the old area covered less of the river. It comes from drawing the areas better, not from a better forecast.
