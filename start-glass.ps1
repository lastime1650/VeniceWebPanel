# 글래스 UI 시험판 서버 (127.0.0.1:46675) — dist-glass/ 를 내고 나머지는 3847 로 넘김
#  빌드: node scripts/render/render-lock.mjs run -- npx vite build --mode glass
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $root 'data\glass-preview.log'
Start-Process -WindowStyle Hidden -FilePath 'node' -ArgumentList 'server/glass-preview.js' -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError "$log.err"
Write-Host "글래스 UI 시험판: http://127.0.0.1:46675/"
