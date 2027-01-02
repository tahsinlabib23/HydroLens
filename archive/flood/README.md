# Archived: flood forecasting (removed Dec 2026)

HydroLens dropped its own flood forecasts in December 2026 to focus on canal and pond filling and riverbank erosion. FFWC (BWDB) is the official flood warning service, and a second, unofficial forecast that could disagree with it was judged a liability.

The models were also weak where it mattered:
- The HAND flood map scored near chance against real 2017 and 2024 flood maps ([docs/flood-validation-unosat.md](docs/flood-validation-unosat.md)). Adding BWDB polders made it worse.
- The river-level alerts matched real land flooding only weakly (Spearman 0.35).
- None of it could be checked against observed water levels without FFWC data access.

**What is here** (kept for reference; not wired into the app, and the scripts no longer run as-is because their modules moved):
- `modules/`: `flood_forecast.py` (GloFAS exceedance v1/v2, NE Haor rain model, Haor advisory), `flood_discharge.py` (Open-Meteo GloFAS), `ffwc_feed.py` (FFWC gauge adapter).
- `scripts/`: training, backtests and validation (GloFAS skill, FFWC danger levels, UNOSAT, polder check, ICIMOD 2020 comparison).
- `docs/`: the write-ups of those checks. Paths in them such as `scripts/...`, `canalwatchai/flood_forecast.py` and `docs/guides/...` are the old ones: look in `scripts/`, `modules/` and `docs/` here.
- `views/jamuna_skill/`: the old `/forecast-skill` page (July 2020 Jamuna flood replay, ICIMOD comparison, early erosion pilot table), built by `scripts/build_jamuna_skill_report.py`.
- `tests/`: the old flood tests.

**What was removed from the app:**
- the flood forecast and HAND API routes;
- the CAP v1.2 flood feed;
- the river-discharge and GloFAS review routes;
- the `/forecast-skill` evidence page;
- the 14-day flood card and Haor advisory;
- flood logging and scoring in the forecast log;
- the Sunamganj flash-flood pilot area.

**What replaced it:** a "Flood information" card that links to the FFWC observed and forecast water levels and its 10- and 15-day forecasts, plus the 999 and 1090 numbers.

**What is left on disk:** model files in `.data/models/flood_exceedance*.json` and cached GloFAS data in `.data/` were left in place. Two erosion research scripts (`scripts/bank_risk_flood_test.py`, `scripts/erosion_flood_driver.py`) still read the cached GloFAS data.

**To restore:** move the files back and re-add the routes. The full pre-removal working tree is backed up in `.data/backups/pre_flood_removal_20261220/`.
