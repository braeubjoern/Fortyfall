# Unzips the Windows package, starts it and checks that its server answers with the right version.
# Usage: start-test.ps1 <Fortyfall-<version>-windows-x64.zip>
param([Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = 'Stop'

$version = [regex]::Match((Split-Path $Zip -Leaf), '^Fortyfall-(.+)-windows-x64\.zip$').Groups[1].Value
if (-not $version) { throw "Unexpected file name: $Zip" }
$dir = Join-Path ([IO.Path]::GetTempPath()) "fortyfall-start-test-$PID"
New-Item -ItemType Directory $dir | Out-Null
tar.exe -xf $Zip -C $dir
if ($LASTEXITCODE) { throw 'The ZIP cannot be unpacked.' }

$env:UPDATE_CHECK = '0'
$env:PORT = '34571'
$env:STATE_FILE = Join-Path $dir 'state.json'
Start-Process (Join-Path $dir 'Fortyfall\Fortyfall.cmd')
try {
  $health = $null
  for ($i = 0; $i -lt 60 -and -not $health; $i++) {
    Start-Sleep 2
    try { $health = Invoke-RestMethod "http://127.0.0.1:$env:PORT/healthz" -TimeoutSec 2 } catch {}
  }
  if (-not $health) { throw 'The server did not answer within two minutes.' }
  if ($health.version -ne $version) { throw "The server answers with version $($health.version), expected $version." }
  # The console must stay open, not only the server come up for a moment.
  Start-Sleep 10
  $window = Get-Process | Where-Object { $_.Path -like "$dir*" -and $_.MainWindowTitle -like 'Fortyfall*' }
  if (-not $window) { throw 'The server runs, but there is no console window.' }
  Write-Host "Fortyfall $version started: $($window.MainWindowTitle)"
} finally {
  Get-Process | Where-Object { $_.Path -like "$dir*" } | Stop-Process -Force -ErrorAction SilentlyContinue
}
