# Scheduled refresh

Two Windows Task Scheduler jobs (current user, no admin rights) keep the data-driven layers current:

| Task | When | What |
|---|---|---|
| **HydroLens refresh** | Weekly, Sunday 10:00 (runs at next start-up if the PC was off) | `scripts/yearly_refresh.py`: every step checks whether it's due and skips work already done |
| **HydroLens forecast scoring** | Daily 09:00 | `scripts/score_forecast_log.py --issue`: logs today's forecasts and scores past ones |

Steps in the weekly refresh, in order:

| Step | Due | Does |
|---|---|---|
| radar | after 15 November | Sentinel-1 mid-Oct to mid-Nov bankline composites for every river region (the forecast's "bank after this monsoon" box) |
| masks | 10 January – 30 September | last season's post-monsoon water masks for every erosion reach; reaches already done are skipped, and a reach with no clear scene yet is retried next week |
| erosion | when a reach has a newer mask than the map | retrains the production U-Net on all masks (about 25 minutes) and rebuilds the "Erosion probability next year" map; if training fails, it reuses the saved model |
| scoring | every run | same as the daily task |

Each step runs in its own process with a time limit. A failed step is logged and the others still run.

- Log: `.data/refresh/refresh.log` (scheduler output: `.data/refresh/scheduler.log`). Last run's status: `.data/refresh/status.json`.
- Check what would run: `.\.venv\Scripts\python.exe scripts\yearly_refresh.py --dry-run`
- Force one step: `.\.venv\Scripts\python.exe scripts\yearly_refresh.py --only radar --force`
- Re-register or change the time: `.\scripts\register_refresh_task.ps1 -Day Sunday -At 10:00`
- Remove: `Unregister-ScheduledTask -TaskName "HydroLens refresh" -Confirm:$false` (and the same for "HydroLens forecast scoring")

The task needs the PC on and online; it does nothing destructive.

## Checking a run

Each command writes a journal under `.data/refresh/runs/` and prints its run ID and terminal state.
A failed step or scoring exception makes the command exit with an error after processing the remaining work.
If Windows stops a job before it can finish logging, the dashboard shows interrupted after the configured limit
(one hour daily, eight hours weekly). The next start records the prior interruption as failed.
The dashboard polls `/api/v1/refresh-status` once a minute. Unknown means no readable journal yet.
File ages measure when the local products were written. The selected satellite image age uses its acquisition time.
A new scorecard can contain pending forecasts.

## Model inventory

Run `python scripts/build_model_manifest.py` after replacing local checkpoints. The repository's
`model_manifest.json` covers model files in `.data/models` and the erosion layer checkpoint directory.
It excludes archives, experimental research directories, and byte-identical legacy aliases.
Dates marked file_mtime are file timestamps. Unversioned checkpoints use a checksum prefix.
A null score means no matching evaluation was found. The 24-feature canal model uses
`canal_fill_gbdt_v3.joblib`. Older installations can still load the v2 filename.
