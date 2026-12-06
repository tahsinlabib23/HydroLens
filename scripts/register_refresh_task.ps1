# Registers the HydroLens refresh as a weekly Windows Task Scheduler job (current user, no admin rights needed):
#   scripts\yearly_refresh.py   (radar banklines after 15 Nov, masks from 10 Jan, erosion map when masks change,
#                                forecast scoring every run; each step skips itself until it is due)
# Also registers the daily forecast scoring job (scripts\register_forecast_scoring_task.ps1) if it is missing.
# Run once:   .\scripts\register_refresh_task.ps1
# Remove:     Unregister-ScheduledTask -TaskName "HydroLens refresh" -Confirm:$false
param([string]$Day = "Sunday", [string]$At = "10:00")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) { throw "Python environment not found at $python" }
$log = Join-Path $root ".data\refresh\scheduler.log"
New-Item -ItemType Directory -Force (Split-Path -Parent $log) | Out-Null

$action = New-ScheduledTaskAction -Execute "cmd.exe" `
    -Argument "/c `"`"$python`" -u scripts\yearly_refresh.py >> `"$log`" 2>&1`"" `
    -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $Day -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 8) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "HydroLens refresh" -Action $action -Trigger $trigger -Settings $settings `
    -Description "HydroLens: radar banklines, post-monsoon masks, erosion probability map, forecast scoring (each only when due)" -Force | Out-Null
Write-Host "Registered 'HydroLens refresh' weekly on $Day at $At. Log: $log (details: .data\refresh\refresh.log)"

if (-not (Get-ScheduledTask -TaskName "HydroLens forecast scoring" -ErrorAction SilentlyContinue)) {
    & (Join-Path $PSScriptRoot "register_forecast_scoring_task.ps1")
}
