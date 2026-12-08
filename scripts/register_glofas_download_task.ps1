# Keeps the GloFAS reforecast download going across sleep, restarts and closed sessions (current user, no admin):
# runs at logon and every 4 hours; the downloader skips files it already has, so finished months cost nothing and
# the job exits quickly once everything is in. Control runs first, then the ensemble, for the flood months below.
# Run once:   .\scripts\register_glofas_download_task.ps1
# Remove:     Unregister-ScheduledTask -TaskName "HydroLens GloFAS download" -Confirm:$false
param([string]$Months = "2004-07,2004-08,2007-07,2007-08,2017-07,2017-08,2019-07,2019-08,2020-07,2020-08,2022-07,2022-08")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) { throw "Python environment not found at $python" }
$log = Join-Path $root ".data\reference\glofas\reforecast\dl_scheduled.log"
New-Item -ItemType Directory -Force (Split-Path -Parent $log) | Out-Null

$cmd = "`"$python`" -u scripts\download_glofas_reforecast.py --per-year --products control --year-months $Months >> `"$log`" 2>&1 & " +
       "`"$python`" -u scripts\download_glofas_reforecast.py --per-year --products ensemble --year-months $Months >> `"$log`" 2>&1"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c $cmd" -WorkingDirectory $root
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Hours 4) -RepetitionDuration (New-TimeSpan -Days 30)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Days 3) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "HydroLens GloFAS download" -Action $action -Trigger @($atLogon, $repeat) -Settings $settings `
    -Description "Resume the GloFAS reforecast download for the flood-skill test (skips files already downloaded)" -Force | Out-Null
Write-Host "Registered 'HydroLens GloFAS download' (at logon + every 4 h for 30 days). Log: $log"
