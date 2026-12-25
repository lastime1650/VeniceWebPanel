# Throttled C: drive size survey, v2 (orchestrator 2026-12-19). v1 (per-entry PowerShell walk in background mode) managed only ~180 entries/s.
# Each folder is listed by robocopy /L (metadata only, nothing is copied or read). It runs at Idle priority, one folder at a time,
# with a $PauseS pause after each, so disk and CPU stay free for the OS.
# A folder bigger than $SplitGB is split into its children, down to depth $MaxDepth.
# Skipped: C:\Windows (only DISM cleanup can shrink it) and junctions or symlinks (/XJ). The root files (pagefile, hiberfil) are listed separately.
# Output: reports/disk-scan/sizes2.json (path, GB, files), updated after every folder; progress in progress2.log.
param([string]$Root = 'C:\', [double]$SplitGB = 15, [int]$MaxDepth = 4, [int]$PauseS = 2)
$out = 'C:\VeniceWeb\reports\disk-scan'; New-Item -ItemType Directory -Force -Path $out | Out-Null
$log = Join-Path $out 'progress2.log'; $res = New-Object System.Collections.Generic.List[object]
"$(Get-Date -Format s) start" | Out-File $log -Encoding utf8
function Save { $tmp = Join-Path $out 'sizes2.json.tmp'; ($res | ConvertTo-Json -Depth 2) | Out-File $tmp -Encoding utf8; Move-Item -Force $tmp (Join-Path $out 'sizes2.json') }
function Measure-Dir([string]$p) {
  $si = New-Object System.Diagnostics.ProcessStartInfo 'robocopy.exe'
  $si.Arguments = "`"$p`" `"$env:TEMP\__nul_dst`" /L /S /XJ /NFL /NDL /NJH /BYTES /R:0 /W:0 /MT:2"
  $si.RedirectStandardOutput = $true; $si.UseShellExecute = $false; $si.CreateNoWindow = $true
  $pr = [System.Diagnostics.Process]::Start($si); try { $pr.PriorityClass = 'Idle' } catch {}
  $o = $pr.StandardOutput.ReadToEnd(); $pr.WaitForExit()
  # summary rows in order: dirs, files, bytes (labels are localized and arrive garbled, so go by order; the times row has h:mm:ss)
  $nums = @(); foreach ($l in $o -split "`n") { if ($l -match '^\s*\S+\s*:\s+(\d+)\s+\d+\s') { $nums += [double]$Matches[1] } }
  $f = if ($nums.Count -ge 3) { $nums[$nums.Count-2] } else { 0 }; $b = if ($nums.Count -ge 3) { $nums[$nums.Count-1] } else { 0 }
  return @($b, $f)
}
function Walk([string]$p, [int]$depth) {
  $m = Measure-Dir $p; $gb = [Math]::Round($m[0] / 1GB, 2)
  $res.Add([pscustomobject]@{ path = $p; GB = $gb; files = $m[1]; depth = $depth }); Save
  "$(Get-Date -Format s) $gb GB $($m[1]) files $p" | Out-File $log -Append -Encoding utf8
  if ($m[1] -gt 5000) { Start-Sleep -Seconds $PauseS }   # pause only after a big listing
  if ($gb -ge $SplitGB -and $depth -lt $MaxDepth) {
    Get-ChildItem -LiteralPath $p -Directory -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Walk $_.FullName ($depth + 1) }
  }
}
Get-ChildItem -LiteralPath $Root -File -Force -ErrorAction SilentlyContinue | ForEach-Object { $res.Add([pscustomobject]@{ path = $_.FullName; GB = [Math]::Round($_.Length / 1GB, 2); files = 1; depth = 1 }) }
Get-ChildItem -LiteralPath $Root -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'Windows' -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Walk $_.FullName 1 }
Save; "$(Get-Date -Format s) done" | Out-File $log -Append -Encoding utf8
