param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$projectRuntime = Join-Path $PSScriptRoot ".venv"
$sharedRuntime = Join-Path $env:LOCALAPPDATA "CanalWatchAI\venv"
$projectPython = Join-Path $projectRuntime "Scripts\python.exe"
$sharedPython = Join-Path $sharedRuntime "Scripts\python.exe"
$runtimeRoot = if (Test-Path -LiteralPath $projectPython) { $projectRuntime } else { $sharedRuntime }
$venvPython = Join-Path $runtimeRoot "Scripts\python.exe"
$requirementsPath = Join-Path $PSScriptRoot "requirements.txt"
$requirementsStamp = Join-Path $runtimeRoot "requirements.sha256"

if (-not (Test-Path -LiteralPath $venvPython)) {
    throw "The CanalWatchAI Python environment is not installed. Run .\start-local.ps1 first; the existing API was not stopped."
}

$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
    $requirementsHash = [System.Convert]::ToBase64String(
        $sha256.ComputeHash([System.IO.File]::ReadAllBytes($requirementsPath))
    )
} finally {
    $sha256.Dispose()
}
$installedHash = if (Test-Path -LiteralPath $requirementsStamp) {
    (Get-Content -LiteralPath $requirementsStamp -Raw).Trim()
} else {
    ""
}

$dependenciesAvailable = $false
& $venvPython -c "import fastapi, uvicorn, earthaccess, harmony, rasterio, sklearn, joblib, PIL" 2>$null
if ($LASTEXITCODE -eq 0) { $dependenciesAvailable = $true }
if (($installedHash -ne $requirementsHash) -or (-not $dependenciesAvailable)) {
    Write-Host "Updating the project's pinned Python dependencies before restarting."
    & $venvPython -m pip install -r $requirementsPath
    if ($LASTEXITCODE -ne 0) {
        throw "Dependency update failed; the existing API was left running."
    }
    Set-Content -LiteralPath $requirementsStamp -Value $requirementsHash -NoNewline
}

$owners = @(Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
    Where-Object { $_.OwningProcess -and $_.OwningProcess -ne 0 } |
    Select-Object -ExpandProperty OwningProcess -Unique)
if ($owners.Count -gt 0) {
    $runtimePython = $null
    $venvConfig = Join-Path $runtimeRoot "pyvenv.cfg"
    if (Test-Path -LiteralPath $venvConfig) {
        foreach ($configLine in Get-Content -LiteralPath $venvConfig) {
            if ($configLine -match '^\s*executable\s*=\s*(.+?)\s*$') {
                $runtimePython = $Matches[1]
                break
            }
        }
    }
    $allowedPythonPaths = @($projectPython, $sharedPython, $runtimePython) |
        Where-Object { Test-Path -LiteralPath $_ } |
        ForEach-Object { [System.IO.Path]::GetFullPath($_) }
    $verifiedOwners = @()
    foreach ($ownerPid in $owners) {
        $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid"
        if (-not $processInfo -or $allowedPythonPaths -notcontains $processInfo.ExecutablePath) {
            throw "Port $Port is owned by a process outside this project's Python environment. Nothing was stopped."
        }
        $commandLine = [string]$processInfo.CommandLine
        if ($commandLine -notmatch '(?i)(?:^|\s)-m\s+uvicorn\s+canalwatchai\.main:app(?:\s|$)' -or
            $commandLine -notmatch '(?i)--host\s+127\.0\.0\.1(?:\s|$)' -or
            $commandLine -notmatch "(?i)--port\s+$Port(?:\s|$)") {
            throw "The listener does not match CanalWatchAI's local Uvicorn command on port $Port. Nothing was stopped."
        }
        $processOwner = Invoke-CimMethod -InputObject $processInfo -MethodName GetOwner
        if ($processOwner.ReturnValue -ne 0 -or $processOwner.User -ne $env:USERNAME) {
            throw "The listener is not owned by the current Windows user. Nothing was stopped."
        }
        $verifiedOwners += [int]$ownerPid
    }

    Write-Host "Verified the existing CanalWatchAI API process(es): $($verifiedOwners -join ', ')."
    foreach ($ownerPid in $verifiedOwners) {
        $listenerInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid"
        $parentInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $($listenerInfo.ParentProcessId)"
        Write-Host ("Listener PID {0}: {1}; parent PID {2}: {3}" -f $ownerPid, $listenerInfo.Name, $listenerInfo.ParentProcessId, $parentInfo.Name)
        Write-Host ("Command line: {0}" -f $listenerInfo.CommandLine)
    }
    Write-Host "Stopping the verified CanalWatchAI listener automatically; no terminal search is required."
    foreach ($ownerPid in $verifiedOwners) {
        Stop-Process -Id $ownerPid -ErrorAction Stop
    }
    $stopDeadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        Start-Sleep -Milliseconds 250
        $remainingOwners = @(Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
            Where-Object { $_.OwningProcess -and $_.OwningProcess -ne 0 } |
            Select-Object -ExpandProperty OwningProcess -Unique)
    } while (($remainingOwners.Count -gt 0) -and ([DateTime]::UtcNow -lt $stopDeadline))
    if ($remainingOwners.Count -gt 0) {
        throw "Port $Port still has a process owner after stopping the verified CanalWatchAI listener. Nothing was started."
    }
}

Write-Host "Starting CanalWatchAI from the current workspace. Keep this terminal open; Ctrl+C stops the API."
& (Join-Path $PSScriptRoot "start-local.ps1") -Port $Port
