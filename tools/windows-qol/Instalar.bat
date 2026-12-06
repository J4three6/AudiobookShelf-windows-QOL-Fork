@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar.ps1"
set "QOL_EXIT=%ERRORLEVEL%"
if not "%QOL_EXIT%"=="0" pause
exit /b %QOL_EXIT%
