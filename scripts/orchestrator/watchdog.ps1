# Orchestrator watchdog (CLAUDE.md "Orchestrator autonomy", docs/orchestration/jongno-plan.md ?3.6).
# Runs in the background and exits with one EVENT line when the orchestrator must act:
#   blocked   - _blocked.txt appeared or changed
#   tab       - the Naver Edge (9333) map.naver.com tab count is not the expected one (1 Codex window + 1 Claude window 'claude-t1' once _claude-tab.json exists, 2026-12-17)
#   idle      - no capture process for IdleMin minutes while no block file exists (skip with -NoIdle)
#   disk      - C: free below 15 GB
#   heartbeat - MaxMin minutes passed
# Read-only: it never touches the tab, files or processes.
param([int]$MaxMin = 90, [int]$IdleMin = 15, [switch]$NoIdle)
$ErrorActionPreference = 'SilentlyContinue'
$s = 'C:\VeniceWeb\refs\roadview\seoul'
$block = Join-Path $s '_blocked.txt'
$t0 = Get-Date
$stamp0 = if (Test-Path $block) { (Get-Item $block).LastWriteTimeUtc.Ticks } else { 0 }
$idleSince = $null
function Get-MapTabs { try { @((Invoke-RestMethod -Uri 'http://127.0.0.1:9333/json/list' -TimeoutSec 5) | ForEach-Object { $_ } | Where-Object { $_.type -eq 'page' -and $_.url -like 'https://map.naver.com*' }).Count } catch { -1 } }
function Get-CaptureCount { @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'rv-seoul[\\/]run\.mjs|capture\.mjs' }).Count }
while ($true) {
  $now = Get-Date
  $stamp = if (Test-Path $block) { (Get-Item $block).LastWriteTimeUtc.Ticks } else { 0 }
  if ($stamp -ne 0 -and $stamp -ne $stamp0) { "EVENT blocked $(Get-Date -Format 'HH:mm:ss'): " + ((Get-Content $block -Raw -Encoding UTF8) -replace '\s+', ' '); exit 0 }
  if ($stamp -eq 0) { $stamp0 = 0 }
  $tabs = Get-MapTabs
  # 2026-12-17 17:25: only Claude's own window matters (Codex may close its window when its work ends).
  $ct = 'C:\VeniceWeb\refs\roadview\seoul\_claude-tab.json'
  $claudeOk = $true
  if (Test-Path $ct) { try { $tid = (Get-Content $ct -Raw | ConvertFrom-Json).targetId; $ids = (Invoke-RestMethod -TimeoutSec 5 http://127.0.0.1:9333/json/list | Where-Object { $_.type -eq 'page' }).id; $claudeOk = $ids -contains $tid } catch { $claudeOk = $false } }
  if (-not $claudeOk) { "EVENT tab $(Get-Date -Format 'HH:mm:ss'): map tabs = $tabs claude=$claudeOk"; exit 0 }
  $free = [Math]::Round((Get-PSDrive C).Free / 1GB, 1)
  if ($free -lt 15) { "EVENT disk $(Get-Date -Format 'HH:mm:ss'): C free $free GB"; exit 0 }
  if (-not $NoIdle -and $stamp -eq 0) {
    if ((Get-CaptureCount) -eq 0) {
      if (-not $idleSince) { $idleSince = $now }
      elseif (($now - $idleSince).TotalMinutes -ge $IdleMin) { "EVENT idle $(Get-Date -Format 'HH:mm:ss'): no capture process for $IdleMin min"; exit 0 }
    } else { $idleSince = $null }
  }
  if (($now - $t0).TotalMinutes -ge $MaxMin) { "EVENT heartbeat $(Get-Date -Format 'HH:mm:ss'): tabs=$tabs free=${free}GB captures=$(Get-CaptureCount)"; exit 0 }
  Start-Sleep -Seconds 60
}

