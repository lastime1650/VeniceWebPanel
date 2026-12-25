# 공개 베타 서버 시작 (127.0.0.1:3850 — 바깥 공개는 Tailscale Funnel 8443 이 맡음, 4단계에서 켬)
# 본 서버(3847, start-venice-studio)와 따로 돈다. 꺼지면 5초 뒤 다시 켠다.
#   powershell -ExecutionPolicy Bypass -File .\start-beta.ps1
# 비상 정지: data\beta\OFF 파일을 만들면 /health 말고 전부 503 (서버는 켜진 채)
Set-Location -Path $PSScriptRoot
$log = Join-Path $PSScriptRoot 'data\beta\logs\server.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
while ($true) {
  "[$(Get-Date -Format s)] start" | Out-File -FilePath $log -Append -Encoding utf8
  & node server/beta-server.js *>> $log
  "[$(Get-Date -Format s)] exited ($LASTEXITCODE), restart in 5 s" | Out-File -FilePath $log -Append -Encoding utf8
  Start-Sleep -Seconds 5
}
