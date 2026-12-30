$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
Write-Host "Starting Venice Studio on 0.0.0.0:3847 (Local: http://127.0.0.1:3847) ..." -ForegroundColor Cyan
# The page opens once the server answers
Start-Process -NoNewWindow "C:\Program Files\nodejs\node.exe" "scripts\open-when-ready.mjs"
& "C:\Program Files\nodejs\node.exe" "server\index.js"
