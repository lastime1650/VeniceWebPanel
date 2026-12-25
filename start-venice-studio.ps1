$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
Write-Host "Starting Venice Studio on 0.0.0.0:3847 (Local: http://127.0.0.1:3847) ..." -ForegroundColor Cyan
Start-Process "http://127.0.0.1:3847"
& "C:\Program Files\nodejs\node.exe" "server\index.js"
