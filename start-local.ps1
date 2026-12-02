param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$projectRuntime = Join-Path $PSScriptRoot ".venv"
$sharedRuntime = Join-Path $env:LOCALAPPDATA "CanalWatchAI\venv"
$runtimeRoot = if (Test-Path -LiteralPath (Join-Path $projectRuntime "Scripts\python.exe")) {
    $projectRuntime
} else {
    $sharedRuntime
}
$venvPython = Join-Path $runtimeRoot "Scripts\python.exe"
$requirementsPath = Join-Path $PSScriptRoot "requirements.txt"
$requirementsStamp = Join-Path $runtimeRoot "requirements.sha256"

if (-not (Test-Path -LiteralPath $venvPython)) {
    python -m venv $runtimeRoot
    if ($LASTEXITCODE -ne 0) { throw "Could not create the local Python environment." }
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
& $venvPython -c "import fastapi, uvicorn, earthaccess, harmony, rasterio" 2>$null
if ($LASTEXITCODE -eq 0) { $dependenciesAvailable = $true }

if (($installedHash -ne $requirementsHash) -or (-not $dependenciesAvailable)) {
    & $venvPython -m pip install -r $requirementsPath
    if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed." }
    Set-Content -LiteralPath $requirementsStamp -Value $requirementsHash -NoNewline
}

& $venvPython -m uvicorn canalwatchai.main:app --host 127.0.0.1 --port $Port
