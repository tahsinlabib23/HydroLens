# Flood layers vs real flood maps (UNOSAT, 2017 and 2024)

Scripts: `scripts/validate_flood_layers_unosat.py` (HAND and JRC vs floods) plus the GloFAS comparison recorded in `.data/research/flood_validation/glofas_vs_unosat.json`.

**Data:** UNOSAT satellite-detected flood water (CC BY-SA, via HDX), downloaded 16 Dec 2026 into `.data/research/flood_validation/raw/` with the user's approval. These are "new water / water increase" layers, so normal river and haor water is not counted. Pixels outside each map's analysed area are left out.

| File | Layers used |
|---|---|
| `TC20240502BGD` (July 2024 release) | Nationwide floods for 22–29 Jun, 4–11 Jul and 16–23 Jul 2024; Sylhet division, 19–22 Jun 2024 |
| `FL20170815BGD` | Central Bangladesh 12 and 22 Aug 2017; north-west Bangladesh 16 Aug 2017 |

The checks cover the seven HAND sites on the same 30 m grid. Only land is counted (JRC water occurrence < 50%). An event is scored at a site only where it flooded at least 1% of that site's land, which left 27 site-events.

## 1. HAND "low-lying land" barely predicts where floods went

| Measure (median over 27 site-events) | HAND | JRC 1984–2021 water occurrence |
|---|---|---|
| AUC: how well it ranks flooded land (0.5 = chance) | **0.61** | 0.59 |
| Lift of the app's HAND ≤ 1.5 m class | **1.13×** | — |
| Lift of the lowest 20% of HAND | 1.25× | — |

How it varies:
- **Better than average:** Chandpur (AUC 0.76; lowest 20% lift about 2.6–2.8×) and Padma (0.66–0.72).
- **Big 2017 floods:** it ranks better there, at 0.63–0.83, when 30–67% of the land went under water.
- **Reversed** (worse than chance):
  - Sunamganj in 2024 (0.33–0.44) and Arial Beel in 2024 (0.41–0.43). There the lowest ground is normally water-covered already, so the *new* flood water spread over somewhat higher land.
  - Kazipur and Teesta in July 2024 (about 0.47–0.51).

**Verdict:** HAND is not a usable flood-prone map at these sites. Neither the app's ≤ 1.5 m class nor a tighter "lowest 20%" class passes. Past water occurrence (JRC) is no better on its own. Both get the haor and beel case backwards. The layer stays off by default; the recommended next step is to remove it from the map list.

## 2. River above its 2-year flood level vs land actually flooded

The flood alerts predict GloFAS river discharge passing the local 2-year flood level (Q/RP2 ≥ 1). For the 16 site-events with GloFAS data (Sariakandi, Kazipur and Sunamganj; Teesta and Padma were not matched to a GloFAS series in this run), the maximum Q/RP2 in each window was compared with the share of land flooded.

- **Correlation:** Spearman 0.35 (p = 0.18), which is weak and not significant.
- **Big floods:** of the 9 windows where 10% or more of the land was flooded, GloFAS was above the 2-year level in only 5.
- **Flooding lags the river peak.** The 22 Aug 2017 Jamuna maps show 32–38% of Sariakandi and Kazipur flooded while GloFAS had already fallen to 0.7× the 2-year level (it peaked about 12 Aug). Water stays on the land for days to weeks after the river peaks.
- **The reverse also happens.** Sunamganj, 22–29 Jun 2024: 11% flooded at 0.92× the 2-year level.

**Verdict:** the alert target ("river high") is not the same as "land under water now". Alerts should be worded as river warnings ("the river is likely to rise above its usual flood level"), not as "your area will flood". They also need observed water levels (FFWC) to be validated properly.

## Caveats

- UNOSAT layers are multi-day composites and are marked "not yet field validated".
- "New water" depends on UNOSAT's reference water, which is why normally wet haor and beel bottoms count as not flooded.
- 27 site-events (16 for the GloFAS comparison) from two flood years is a small sample.
- Attribution: UNOSAT / UNITAR, CC BY-SA. The data are used for validation only and are not redistributed in the app.

## App changes made (16 Dec 2026)

- **HAND layer removed from the map.** The layer list, its legend and popup, and the frontend fetch are gone. The server endpoint `/api/v1/forecasts/flood-susceptibility/{region}` and `scripts/build_hand_flood_layers.py` stay as research tools only.
- **Flood alerts now worded as river warnings:**
  - Tier text reads "River unlikely to reach / may rise to / likely to rise above its usual (2-year) flood level".
  - The summary now says it forecasts the river level, not which land goes under water. Land can flood days after the peak, or not at all behind embankments, and users should follow FFWC and BWDB.
  - The 14-day card is titled "Will the river reach its flood level? (next 14 days)".
  - The Haor advisory text talks about the Surma–Kushiyara rising above its pre-monsoon flood level, which may overtop haor embankments.
- **Bangla** section intro updated to match.
