# Throttled C: drive size survey (orchestrator, user 2026-12-19: "400GB 확보 가능한지 봐줘", measure in the background, with a rate
# limit so heavy reads do not shake the OS).
# - Process enters Windows background mode (PROCESS_MODE_BACKGROUND_BEGIN): very low I/O and memory priority, idle CPU.
# - Metadata only (directory listings, file sizes); file contents are never read.
# - Rate limit: after every $Batch entries it sleeps $SleepMs, so it stays at about 20k entries per second or fewer.
# - Reparse points (junctions, symlinks, OneDrive placeholders) are not followed, and hardlinked files are counted once per path.
# - Output: sizes of every folder down to depth $Depth, written every 60 s and at the end to reports/disk-scan/sizes.json, plus progress.log.
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\orchestrator\disk-scan.ps1 [-Root C:\] [-Depth 4]
param([string]$Root = 'C:\', [int]$Depth = 4, [int]$Batch = 2000, [int]$SleepMs = 100)
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace W -Name P -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool SetPriorityClass(System.IntPtr h, uint c); [DllImport("kernel32.dll")] public static extern System.IntPtr GetCurrentProcess();'
[void][W.P]::SetPriorityClass([W.P]::GetCurrentProcess(), 0x00100000)   # PROCESS_MODE_BACKGROUND_BEGIN
$out = 'C:\VeniceWeb\reports\disk-scan'; New-Item -ItemType Directory -Force -Path $out | Out-Null
$log = Join-Path $out 'progress.log'
"$(Get-Date -Format s) start root=$Root depth=$Depth batch=$Batch sleep=$SleepMs" | Out-File $log -Encoding utf8
$size = @{}; $count = @{}
$rootLen = $Root.TrimEnd('\').Length
function Add-Up([string]$dir, [long]$bytes, [long]$files) {
  $rel = $dir.Substring([Math]::Min($rootLen, $dir.Length)).TrimStart('\')
  $parts = if ($rel) { $rel.Split('\') } else { @() }
  $k = $Root.TrimEnd('\')
  $size[$k] = $size[$k] + $bytes; $count[$k] = $count[$k] + $files
  for ($i = 0; $i -lt [Math]::Min($Depth, $parts.Length); $i++) { $k = $k + '\' + $parts[$i]; $size[$k] = $size[$k] + $bytes; $count[$k] = $count[$k] + $files }
}
function Save {
  $rows = foreach ($k in $size.Keys) { [pscustomobject]@{ path = $k; GB = [Math]::Round($size[$k] / 1GB, 3); files = $count[$k] } }
  $tmp = Join-Path $out 'sizes.json.tmp'
  ($rows | Sort-Object GB -Descending | ConvertTo-Json -Depth 2) | Out-File $tmp -Encoding utf8
  Move-Item -Force $tmp (Join-Path $out 'sizes.json')
}
$stack = New-Object System.Collections.Generic.Stack[string]; $stack.Push($Root)
$n = 0; $errs = 0; $t0 = Get-Date; $lastSave = Get-Date
while ($stack.Count) {
  $d = $stack.Pop()
  try { $di = New-Object System.IO.DirectoryInfo($d); $items = $di.EnumerateFileSystemInfos() } catch { $errs++; continue }
  $db = [long]0; $df = [long]0
  try {
    foreach ($it in $items) {
      $n++
      if ($n % $Batch -eq 0) { Start-Sleep -Milliseconds $SleepMs }
      if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
      if ($it -is [System.IO.DirectoryInfo]) { $stack.Push($it.FullName) } else { $db += $it.Length; $df++ }
    }
  } catch { $errs++ }
  if ($df) { Add-Up $d $db $df }
  if (((Get-Date) - $lastSave).TotalSeconds -ge 300) { Save; $lastSave = Get-Date; "$(Get-Date -Format s) entries=$n errors=$errs stack=$($stack.Count) at=$d" | Out-File $log -Append -Encoding utf8 }
}
Save
"$(Get-Date -Format s) done entries=$n errors=$errs minutes=$([Math]::Round(((Get-Date)-$t0).TotalMinutes,1))" | Out-File $log -Append -Encoding utf8
