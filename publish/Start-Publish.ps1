$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (!(Test-Path -LiteralPath "$root\dist\index.html")) { throw 'Run npm run build in the publishing folder first.' }
if (Get-NetTCPConnection -State Listen -LocalPort 4857 -ErrorAction SilentlyContinue) { throw 'Port 4857 is in use. No processes were stopped.' }
$node = (Get-Command node.exe).Source
$logs = Join-Path $root '.local\logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$server = Start-Process -FilePath $node -ArgumentList '--no-turbo-fast-api-calls','scripts/serve.mjs' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput "$logs\publish.log" -RedirectStandardError "$logs\publish.err" -PassThru
for ($i=0;$i -lt 45;$i++) {
  if ($server.HasExited) { throw 'See .local/logs/publish.err' }
  Start-Sleep -Milliseconds 500
  try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:4857/api/health' -TimeoutSec 2 } catch { continue }
  if ($health.ok -and $health.port -eq 4857) {
    $server.Id | Set-Content -LiteralPath "$logs\publish.pid"
    Write-Output "VeniceWeb Publish available at http://127.0.0.1:4857 (PID $($server.Id))"
    return
  }
}
throw 'The publishing server did not become ready.'
