@echo off
rem NU40 MCP installer launcher (double-click friendly, no admin needed).
rem Runs scripts\install.ps1 with ExecutionPolicy Bypass for this process only.
rem Arguments are passed through, e.g.:  install.cmd -Clients all
rem If a USB bundle folder "offline" sits next to the repo folder, install.ps1 finds it automatically.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set "NU40_RC=%ERRORLEVEL%"
echo.
pause
exit /b %NU40_RC%
