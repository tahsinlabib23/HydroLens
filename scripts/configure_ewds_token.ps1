$ErrorActionPreference = 'Stop'

$profilePath = Join-Path $env:USERPROFILE '.cdsapirc'
if (Test-Path -LiteralPath $profilePath) {
    throw 'The EWDS profile file already exists. It was left unchanged; review it locally before replacing it.'
}

$token = Read-Host 'Paste the personal EWDS token value (input is hidden)' -AsSecureString
if ($null -eq $token -or $token.Length -eq 0) {
    throw 'No token was entered. No profile file was created.'
}

$pointer = [IntPtr]::Zero
$plainToken = $null
$profileText = $null
$created = $false
try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($token)
    $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    if ([string]::IsNullOrWhiteSpace($plainToken) -or $plainToken -match '[\r\n]') {
        throw 'The token must be one non-empty line. No profile file was created.'
    }

    $profileText = "url: https://ewds.climate.copernicus.eu/api`nkey: $plainToken`n"
    $file = [System.IO.File]::Open(
        $profilePath,
        [System.IO.FileMode]::CreateNew,
        [System.IO.FileAccess]::Write,
        [System.IO.FileShare]::None
    )
    $file.Dispose()
    $created = $true

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = Get-Acl -LiteralPath $profilePath
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($identity)
    $ownerRule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $identity,
        [System.Security.AccessControl.FileSystemRights]::Modify,
        [System.Security.AccessControl.AccessControlType]::Allow
    )
    $acl.SetAccessRule($ownerRule)
    Set-Acl -LiteralPath $profilePath -AclObject $acl

    $encoding = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllText($profilePath, $profileText, $encoding)
}
catch {
    if ($created -and (Test-Path -LiteralPath $profilePath)) {
        Remove-Item -LiteralPath $profilePath -Force -ErrorAction SilentlyContinue
    }
    throw 'Could not safely create the EWDS profile file. No token was printed. Check local file permissions and try again.'
}
finally {
    if ($pointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
    if ($null -ne $token) {
        $token.Dispose()
    }
    $plainToken = $null
    $profileText = $null
}

Write-Output 'EWDS profile saved to %USERPROFILE%\.cdsapirc. Its access is limited to the current Windows user; the token was not displayed.'
