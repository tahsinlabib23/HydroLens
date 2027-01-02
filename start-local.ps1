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
try {
    & $venvPython -c "import fastapi, uvicorn, earthaccess, harmony, rasterio, scipy, sklearn, joblib, PIL" 2>$null
    if ($LASTEXITCODE -eq 0) { $dependenciesAvailable = $true }
} catch {
    # First run: packages are not installed yet, so the import fails and
    # PowerShell would otherwise stop the script before pip install runs.
    $dependenciesAvailable = $false
}

if (($installedHash -ne $requirementsHash) -or (-not $dependenciesAvailable)) {
    & $venvPython -m pip install -r $requirementsPath
    if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed." }
    Set-Content -LiteralPath $requirementsStamp -Value $requirementsHash -NoNewline
}

$frontendDir = Join-Path $PSScriptRoot "frontend"
$frontendIndex = Join-Path $frontendDir "dist\index.html"
if (-not (Test-Path -LiteralPath $frontendIndex)) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        Write-Host "Building HydroLens React UI (frontend/dist missing)..."
        Push-Location -LiteralPath $frontendDir
        try {
            if (-not (Test-Path -LiteralPath (Join-Path $frontendDir "node_modules"))) {
                npm ci
                if ($LASTEXITCODE -ne 0) { throw "Frontend dependency installation failed." }
            }
            npm run build
            if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
        } finally {
            Pop-Location
        }
    } else {
        Write-Warning "frontend/dist/index.html is missing and npm is not installed. Install Node.js 20+ and run 'cd frontend; npm ci; npm run build' to serve the modern HydroLens UI; otherwise '/' will fall back to the legacy page."
    }
}

& $venvPython -m uvicorn canalwatchai.main:app --host 127.0.0.1 --port $Port
