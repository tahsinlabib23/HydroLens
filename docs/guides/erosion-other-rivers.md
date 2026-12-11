# Erosion model on rivers other than the Jamuna

The half-trend model (last edge + 0.5 × recent median rate) was chosen on the Jamuna. This tests it unchanged on three more reaches, with the same 1988–2026 Landsat + Sentinel-2 post-monsoon masks, windows, transects and no-look-ahead rules (`scripts/build_river_erosion_masks.py`, then `scripts/backtest_erosion_pooling.py`). Reach positions were checked against the OSM riverbank polygons.

| Reach | One-year forecasts | Half-trend error | No-change error | Verdict |
|---|---|---|---|---|
| Jamuna (Sariakandi + Kazipur), for reference | 388 | 64.6 m | 67.5 m | half-trend 4% better |
| Lower Meghna at Chandpur | 359 | **28.0 m** | 29.9 m | half-trend 6% better, in all three windows |
| Padma below Goalundo (north bank) | 133 | 32.0 m | **27.4 m** | half-trend 17% worse |
| Teesta near Dalia | 7 | 53.8 m | 48.8 m | too few cases to judge |

**Meghna.** Half-trend holds: it beats no-change in every period (36.1 vs 36.6 m, 28.9 vs 32.4 m, 22.4 vs 24.2 m). Pooling with neighbours was worse there too.

**Padma.** Extrapolating the recent rate hurts. Even the best variant chosen on held-out windows (28.7 m) does not beat no-change. The Padma reach is diagonal and braided, so a transect's rate flips direction often, and any trend overshoots. For the Padma, "no change plus a band" is the honest forecast until a better model exists.

**Teesta.** The dry-season Teesta is a narrow channel in a wide sand bed. Only 7 transects met the wide-water rule used to seed them, so this reach needs a different edge definition (for example the active-channel edge) before it can be tested.

**What this means for the app.** Bank-shift forecasts are offered only for the Jamuna pilots (Sariakandi, Kazipur), where half-trend was validated, so nothing changes today. Before the bank forecast is opened to other rivers:
- the Meghna can use half-trend;
- the Padma should default to no-change with a calibrated band;
- the Teesta needs its own test.

## Turned on in the app (6 Dec 2026)

- **Chandpur · Lower Meghna** (`chandpur_meghna`) and **Padma · below Goalundo** (`padma_23p62_90p04`) are now app regions with bank-shift forecasts, using the same 1988–2026 masks (the last 15 years) in `.data/reference/river_long_masks/`.
- **Routing per river** (`bank_forecast_method` in `canalwatchai/settings.py`): Jamuna and Meghna use half-trend. The Padma uses no change, with a 90% band from the transect's own year-to-year moves (robust spread: 1.48 × median move, minimum 15 m). The Teesta stays off (see the 11 Dec update below).
- Transects on these braided reaches track the bank edge nearest the previous year's (at most 300 m per year). With no prior bank, they start from the edge nearest the middle of the drawn transect, so draw transects across the bank.

## Teesta turned on (11 Dec 2026)

The Teesta is now an app region (`teesta_dalia`) using the **active-belt edge** instead of the water edge. That edge is water plus bare sand the river occupied in the last 10 years. Testable transects rose from 2 to 65 (246 cases). No change beat half-trend (28.4 vs 30.5 m; half-trend worse, 95 % CI +0.4 to +3.9 m), so the Teesta uses no change with a calibrated band (minimum 45 m half-width, 90 % coverage). Yearly moves (5–10 m) are below the measurement noise (about 31 m). Details: [teesta-active-belt.md](teesta-active-belt.md).

## Padma at Rajshahi added (11 Dec 2026)
New app region `padma_rajshahi`. No change beat half-trend there too (22.1 vs 23.3 m, 156 transects), so it uses no change with the Padma band. Details: [padma-rajshahi.md](padma-rajshahi.md).
