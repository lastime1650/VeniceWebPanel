@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Stopping any existing Venice Studio server on port 3847...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -LocalPort 3847 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }"
timeout /t 1 /nobreak >nul
echo Starting Venice Studio on interactive desktop (WinSta0\Default) at 0.0.0.0:3847 ...
start "" "http://127.0.0.1:3847"
:run                                                                                                                                   
"C:\Program Files\nodejs\node.exe" --no-turbo-fast-api-calls server\index.js
set CODE=%ERRORLEVEL%
rem The ":run" line above is the restart label, padded so a window already running this file resumes here safely.
rem --no-turbo-fast-api-calls: Node 26 V8 aborts with "Lazy deopt after a fast API call" (Buffer.byteLength in res.write, 12-20 crash)
rem Exit code 0 = normal shutdown (Ctrl+C, SIGTERM): do not restart.
if "%CODE%"=="0" goto end
rem Another Venice Studio holds the port (this .bat was started again and stopped this server): leave it alone.
powershell.exe -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3847 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"
if errorlevel 1 goto taken
set /a RESTARTS+=1
if %RESTARTS% GTR 20 goto toomany
if not exist data mkdir data
>>data\server-restarts.log echo %date% %time% exit %CODE% restart %RESTARTS%
echo.
echo [%date% %time%] Venice Studio stopped unexpectedly (exit %CODE%). Restarting in 3 seconds (%RESTARTS%/20)...
timeout /t 3 /nobreak >nul
goto run
:taken
echo Another Venice Studio is running on port 3847. This window will not restart it.
goto end
:toomany
echo Venice Studio stopped unexpectedly 20 times. Not restarting again.
:end
pause
