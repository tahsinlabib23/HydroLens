# Northeast flash floods: adding forecast rain

Script: `scripts/evaluate_flash_flood_rain.py` (add `--write-model` to retrain). Model: `.data/models/flood_exceedance_ne_rain_v1.json`.

**Why.** The Surma and Kushiyara rise within 1–3 days of heavy rain on the Meghalaya and Barak hills. That is faster than upstream discharge can signal, and GloFAS handles it poorly. The flood outlook only knew rain that had already fallen.

**Test.** Three northeast sites: Sunamganj (Surma), Sylhet (Surma) and Sherpur (Kushiyara). Data is daily from 1997 to 2024, 30,570 issue days, scored leave-one-year-out. The test adds rain over the next 1, 3 or 7 days (local, Cherrapunji hills, Barak hills) to the v2 state features:
- *ideal*: the ERA5 rain that actually fell, a perfect forecast. This is an upper bound.
- *noisy*: the same rain with forecast-like error (lognormal, σ = 0.7). This is closer to real forecasts.

Hardest case: pre-monsoon (15 Mar – 31 May) days when the river is still below the 2-year flood level, and the target is reaching it within the lead. AUC by lead:

| Lead | Without rain | With noisy forecast rain | With perfect rain |
|---|---|---|---|
| 1 day | 0.998 | 0.998 | 0.998 |
| 3 days | 0.904 | 0.935 | 0.939 |
| 7 days | 0.771 | 0.858 | 0.897 |

Over all days, the 7-day Brier skill rises from 0.44 to 0.49 with noisy rain, and the 3-day skill from 0.59 to 0.62. Forecast rain adds nothing at 1 day, because the river state already tells you.

Caveat: onset events are rare (32 at 7 days). The probabilities for those days are less reliable than the ranking (AUC).

**Deployed.** For any area within 0.5° of these three sites, the flood outlook uses this model instead of v2. It feeds in Open-Meteo forecast rain for the site, Cherrapunji and the Barak hills, and shows those totals in `statistical_outlook.forecast_rain_mm`. The model was trained on the noisy rain, so it does not over-trust a forecast. If the rain forecast cannot be fetched, the outlook says `rain_forecast_unavailable` rather than guessing. Elsewhere nothing changes: v2 is still used for the Jamuna, Ganges, Teesta, Padma and Meghna.

None of the current monitoring areas is in the northeast. This applies to areas added there, including anywhere-scan areas.

**Checked on real archived forecasts (2024–2026) & calibrated pre-monsoon head added:** See `docs/guides/flash-flood-rain-archived-check.md` (`scripts/verify_ne_rain_archived_forecasts.py`). Across 3,150 site-days of real Open-Meteo Previous Runs forecasts, empirical 3–7 day rain error ($\sigma \approx 0.80\text{–}0.98$) is slightly noisier than $\sigma = 0.70$, yet the deployed model preserves `+0.114` 7-day pre-monsoon onset AUC gain strictly out-of-sample in 2025–2026 (`0.777` $\to$ `0.890`, 65 events). A dedicated Mar–May `premonsoon_head` (trained with $\sigma = 0.90$) was added inside `flood_exceedance_ne_rain_v1.json` and wired into `flood_forecast.py` (`premonsoon_exceedance_probability`), lifting 2025–2026 out-of-sample Mar–May BSS to `+0.212–+0.242` (`0.90–0.94` AUC, `0.30–0.37` CSI).

**Haor Boro-harvest advisory & 2014–2024 Mendeley check:** `flood_forecast.py` now emits a structured `haor_advisory` object (72-hour lead, `Mar 15 – May 31 (Boro harvest window)`, upstream Meghalaya hills 3d/7d forecast & recent rain, actionable `high`/`watch`/`low`/`off_season` farmer guidance) surfaced in `ForecastSuiteCards.tsx`. `scripts/check_haor_mendeley_dataset.py` located Mendeley dataset `10.17632/d72ny7rftc` (`haor_flood_events_v1.csv`, 77 Sunamganj/Sylhet events 2014–2024) via the public metadata API, but the anonymous `/public-files/.../file_downloaded` endpoint returned HTTP 403 behind a Cloudflare challenge, so automated CI download is skipped unless downloaded manually in a browser.


## Haor advisory tiers: the model only (16 Dec 2026)

The rule used to raise the tier if **either** of these held:
- the pre-monsoon model's 72-hour chance was high, **or**
- the forecast 3-day rain at Cherrapunji was at least 150 mm ("high") or 80 mm ("watch").

The rain thresholds had never been tested. On 1997–2024 data for Sunamganj, from 15 March to 31 May, the target was the river passing its March–May 2-year flood level within 3 days. On average that happens on 15% of days. Using rain with realistic forecast error (σ 0.9):

| Rain trigger | How often it fires | Right when it fires | Flood days caught |
|---|---|---|---|
| ≥ 150 mm in 3 days | 7% of days | 37% | 55 of 330 |
| ≥ 80 mm in 3 days | 15% of days | 33% | 106 of 330 |

The model itself was tested on 2025–2026, which it never saw in training. At its 0.40 cut-off it was right about 64% of the times it fired (false-alarm ratio 0.36) and caught 18 of 39 flood days, with AUC 0.92.

The tiers now come **only from the model's 72-hour chance**:
- **Warning:** 40% or more.
- **Watch:** 20% or more.
- **Low:** anything below that.
- **Unavailable:** shown in season when the model cannot run. It points users to FFWC and BWDB bulletins instead of guessing from rain.

Hill rain is still shown, but only as context. The Mendeley Haor event list (77 Sunamganj and Sylhet events, 2014–2024) still has to be downloaded by hand in a browser; that comparison is the main check left.
