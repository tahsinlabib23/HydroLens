# Scheduled refresh

Two Windows Task Scheduler jobs (current user, no admin rights) keep the data-driven layers current:

| Task | When | What |
|---|---|---|
| **HydroLens refresh** | Weekly, Sunday 10:00 (runs at next start-up if the PC was off) | `scripts/yearly_refresh.py`: every step checks whether it's due and skips work already done |
| **HydroLens forecast scoring** | Daily 09:00 | `scripts/score_forecast_log.py --issue`: logs today's forecasts and scores past ones |

Steps in the weekly refresh, in order:

| Step | Due | Does |
|---|---|---|
| backup | last one is over 2 days old, so every week | checked, compressed copy of the database, and a zip of the report photos and hand labels, in `.data/backups/auto/`; the newest 4 of each are kept |
| radar | after 15 November | Sentinel-1 mid-Oct to mid-Nov bankline composites for every river region (the forecast's "bank after this monsoon" box) |
| masks | 10 January – 30 September | last season's post-monsoon water masks for every erosion reach; reaches already done are skipped, and a reach with no clear scene yet is retried next week |
| erosion | when a reach has a newer mask than the map, or the bank-risk strips were left unfinished | retrains the production U-Net on all masks (about 25 minutes) and rebuilds the "Erosion probability next year" map; if training fails, it reuses the saved model |
| ponds | from 1 December | looks again at every flagged pond spot in September–November images |
| alerts | every run | notes serious warnings not seen before, for the public feed (`canalwatchai/alerts.py`) |
| old_reports | every run, if `REPORT_KEEP_MONTHS` is set | removes the name, note and photo of old citizen reports (`canalwatchai/retention.py`) |
| river_map | from 24 December | redraws the rivers on the map background from November–December images; a run cut short carries on next week |
| compare | November to May | for each watched place with a newer clear Sentinel-2 picture: compares it with a clear one from about the same day a year earlier and saves it like any other check (`scripts/refresh_comparisons.py`) |
| scoring | every run | same as the daily task |

Each step runs in its own process with a time limit. A failed step is logged and the others still run.

- Log: `.data/refresh/refresh.log` (scheduler output: `.data/refresh/scheduler.log`). Last run's status: `.data/refresh/status.json`.
- Check what would run: `.\.venv\Scripts\python.exe scripts\yearly_refresh.py --dry-run`
- Force one step: `.\.venv\Scripts\python.exe scripts\yearly_refresh.py --only radar --force`
- Re-register or change the time: `.\scripts\register_refresh_task.ps1 -Day Sunday -At 10:00`
- Remove: `Unregister-ScheduledTask -TaskName "HydroLens refresh" -Confirm:$false` (and the same for "HydroLens forecast scoring")

The task needs the PC on and online. On a new computer, also install what the refresh uses:
`.\.venv\Scripts\python.exe -m pip install -r requirements-ml.txt -r requirements-osm.txt`

## Weekly comparisons

- "Clear" means at least 95% of the place itself is free of cloud, not of the whole satellite picture. With no such picture, the old check stays.
- June to October is left out: flood level then changes the water area far more than filling or erosion does.
- Clean-up touches only checks the job made itself (`made_by: weekly_refresh` in the saved result). Each place keeps the newest two and the first of each dry season, plus any that a case or a calibration uses. Checks people ran are never deleted.
- See which pictures it would use: `.\.venv\Scripts\python.exe scripts\refresh_comparisons.py --dry-run`

## Checking a run

Each command writes a journal under `.data/refresh/runs/` and prints its run ID and terminal state.
A failed step or scoring exception makes the command exit with an error after processing the remaining work.
If Windows stops a job before it can finish logging, the dashboard shows interrupted after the configured limit
(one hour daily, eight hours weekly). The next start records the prior interruption as failed.
The dashboard polls `/api/v1/refresh-status` once a minute. Unknown means no readable journal yet.
File ages measure when the local products were written. The selected satellite image age uses its acquisition time.
A new scorecard can contain pending forecasts.

## Health report

`GET /api/v1/health/ops` lists the last weekly run and each step's last result, the two map files, every model's
checksum against `model_manifest.json`, and the last database backup. `status` is `ok` or `attention`; `problems` says
in plain words what needs looking at.

## Database backup

`python scripts/backup_db.py` makes one by hand. The weekly copies are on the same disk as the database, so also
copy one to a USB drive or another disk now and then: `python scripts/backup_db.py --to E:\hydrolens-backups`.
It covers the database, report photos and hand labels, not the models and satellite files in `.data/`. The steps to restore are at the top of the script.

## Model inventory

Run `python scripts/build_model_manifest.py` after replacing local checkpoints. The repository's
`model_manifest.json` covers model files in `.data/models` and the erosion layer checkpoint directory.
It excludes archives, experimental research directories, and byte-identical legacy aliases.
Dates marked file_mtime are file timestamps. Unversioned checkpoints use a checksum prefix.
A null score means no matching evaluation was found. The 24-feature canal model uses
`canal_fill_gbdt_v3.joblib`. Older installations can still load the v2 filename.
