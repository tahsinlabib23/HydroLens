# Registers a daily Windows Task Scheduler job (current user, no admin rights needed) that issues
# today's forecasts for every monitoring region and scores past ones:
#   scripts\score_forecast_log.py --issue
# Run once:   .\scripts\register_forecast_scoring_task.ps1
# Remove:     Unregister-ScheduledTask -TaskName "HydroLens forecast scoring" -Confirm:$false
param([string]$At = "09:00")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root ".venv\Scripts\pythonw.exe"
if (-not (Test-Path -LiteralPath $python)) { throw "Python environment not found at $python" }
$log = Join-Path $root ".data\research\forecast_log\daily.log"
New-Item -ItemType Directory -Force (Split-Path -Parent $log) | Out-Null

# No console window: closing a visible one stops the job (likely why the 13, 20 and 22 Dec 2026 runs never finished).
$action = New-ScheduledTaskAction -Execute $python `
    -Argument "scripts\run_job_hidden.pyw .data\research\forecast_log\daily.log scripts\score_forecast_log.py --issue" `
    -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName "HydroLens forecast scoring" -Action $action -Trigger $trigger -Settings $settings `
    -Description "Issue and score HydroLens flood/canal/erosion forecasts daily" -Force | Out-Null
Write-Host "Registered 'HydroLens forecast scoring' daily at $At. Log: $log"
