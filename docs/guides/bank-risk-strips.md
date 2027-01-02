# Whole-reach bank-risk strips (11 Dec 2026)

*Script: `scripts/build_bank_risk_strips.py`. Layer: `.data/reference/bank_risk/bank_risk_strips.geojson`, served at `/api/v1/reference/bank-risk/geojson`. Map toggle: "Bank Risk Strips".*

## What it is
Instead of drawing a transect, the map shows every outer bank of the 16 Jamuna, Meghna and Padma reaches as 250 m coloured segments. Each segment gives:
- the calibrated chance of retreating more than 50 m by next post-monsoon ([bank-risk-score.md](bank-risk-score.md)): green < 10 %, yellow 10–22 %, orange 22–40 %, red ≥ 40 %;
- the 1-year forecast shift (half-trend, or no change on the Padma) and the per-river calibrated 90 % band ([bank-band-calibration.md](bank-band-calibration.md));
- the buildings, a range of people and the OSM schools between today's bank and the far edge of that band;
- its inputs: largest retreat in the last 3 years, the U-Net probability and the year of the last image.

## How it is built
1. **River corridor:** taken from the latest post-monsoon mask. Water is closed over gaps up to ~400 m and holes are filled, so chars inside the river belong to it, and only the largest piece is kept. Its first and last columns in each row are the two outer banks.
2. **Transects:** every 250 m along the river, one per bank, drawn water to land. Each is the backtest's transect: 200 m into the water and 450 m onto land.
3. **Bank series:** each bank is measured on the last 15 years of masks with the backtest's rule, where a year counts only when there is exactly one clear edge; at least 4 years are needed. A first version reused the app's looser edge tracking. On automatic transects that jumped between side channels and wet fields: the median 90 % band reached 708 m and the median largest recent retreat 146 m, against 52 m in the backtest. That inflated every risk, so it was dropped. With the strict rule the inputs match the data the score and bands were fitted on.
4. **Segments:** consecutive bank points less than 600 m apart on the same bank are joined.
5. **Speed:** a few minutes for all 16 reaches (Sariakandi alone takes about 4 s). The yearly refresh rebuilds the layer right after the erosion-probability map, then runs `scripts/build_bank_changes.py` (about 2.5 minutes), which measures how far each bank moved between the last two seasons for the area pages.

## Coverage (first build)
1,133 segments, about 280 km of outer bank:

| River | Segments | Low | Moderate | High | Very high | Buildings inside the 1-year 90 % band |
|---|---:|---:|---:|---:|---:|---:|
| Jamuna (8 reaches) | 534 | 263 | 120 | 91 | 60 | 1,298 |
| Lower Meghna (4) | 298 | 241 | 39 | 15 | 3 | 190 |
| Padma (4) | 301 | 278 | 13 | 9 | 1 | 468 |

As expected from the base rates, high and very high banks are concentrated on the Jamuna (Gaibandha, Bahadurabad, Sariakandi, Chouhali). Most Padma and Lower Meghna banks are low.

## Limits
- **Gaps in coverage:** banks with no single clear edge in most years are left out. These are braided banks with side channels, which are often active ones, so gaps are not "safe".
- **Outer banks only:** chars inside the river are not scored. The erosion-probability layer covers them.
- **Screening, not legal lines:** the score ranks banks (held-out AUC 0.79) and is calibrated from 2 % to 44 %. It does not say exactly where the bank will be.
- **Exposure counts:** see "Homes and people" below. Schools still come from OpenStreetMap only.

## Homes and people (January 2027)
OpenStreetMap misses many village houses, so the strips now use two free datasets:
- **Buildings:** Google Open Buildings + Microsoft + OpenStreetMap, combined by VIDA (ODbL 1.0; Google part May 2023, file August 2024). `scripts/fetch_river_homes.py` downloads only the parts within about 2 km of the reaches (about 184 MB). Left out: Google buildings with a score under 0.7, anything under 12 m², and buildings that are river on the newest mask.
- **People:** a range between buildings × 4.3 and the WorldPop 2026 map (R2025A v1, an alpha release, CC BY 4.0; 56 MB from data.worldpop.org, kept in `.data/reference/worldpop/`). WorldPop used the same Google and Microsoft buildings, so it is not an independent check.
- **Result:** 9,057 buildings against 3,932 before; on high and very high strips 2,799 against 1,498. Of 679 such strips that had no buildings, 611 still have none, so most really look empty.
- **Photo check, January 2027:** of 48 random Google buildings about 38 were on or beside a visible one and 5 on water or bare sand. Of 23 Microsoft ones about 6 were wrong; they are about an eighth of the total. The counts run somewhat high.
- **Where to go first (`visit_rank`):** the top 10 high and very high strips by chance × people, at least 1 km apart.
- **New reach:** run `fetch_river_homes.py` again after adding one. Until then its strips use OpenStreetMap (`homes_source: osm`).
- **Undo:** the earlier layer is `.data/reference/bank_risk/bank_risk_strips.before_new_homes.geojson`.

## Forecasts are frozen and scored a year later
- **Freezing:** every build also writes `.data/research/bank_forecast_log/issued_<season>.json`, one row per automatic transect. Each row holds the grid cells it covers, the last edge, the 1-year forecast, the 90 % band half-width and P(> 50 m). Rows already logged for a season are never changed; a reach that is new to the log is appended.
- **Scoring:** `scripts/score_bank_forecasts.py` measures the same cells on the next season's mask with the same edge rule. It reports forecast vs no-change error, 90 % band coverage and the risk Brier score against the base rate, in [bank-forecast-scorecard.md](bank-forecast-scorecard.md). The yearly refresh scores the old season first, then freezes the new one.
- **First log:** season 2026, 1,354 transect forecasts, to be scored on the 2026–27 post-monsoon masks.
- **Pipeline check (hindcast, issued as of 2025, scored on 2026):** 841 of 1,248 transects were measurable.
  - **Bands:** 95 % of edges fell inside the 90 % band.
  - **Position error:** forecast 39.0 m against 37.9 m for no change. On the Jamuna, half-trend was worse that year (58.5 vs 54.1 m); on the Meghna it was better (28.1 vs 29.9 m).
  - **Caveat:** this is one season and not out of sample (2026 was in the fitting data), and the hindcast has no risk probabilities. The frozen 2026 log is the first real test.

## Update: Padma at Rajshahi added (11 Dec 2026)
The layer now covers 17 reaches with 1,215 segments. The Rajshahi reach adds 82 segments (63 low, 16 moderate, 3 high) with 1,504 buildings inside the 1-year band. On that never-seen reach the risk score ranked well (AUC 0.84) but under-predicted the level: 8 % predicted against 15 % observed. See [padma-rajshahi.md](padma-rajshahi.md).

## Update: v2

See `bank-risk-v2.md`. The score was refitted with braided banks, chars and Rajshahi (held-out AUC 0.81, calibrated per kind), and the Teesta got its own weak score. Braided and char edges get wider bands. Sariakandi and Kazipur now forecast from the calibrated December series only.
