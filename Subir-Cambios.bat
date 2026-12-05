@echo off
setlocal
title Subir cambios de Read ^& Listen a GitHub
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\Push-Changes.ps1" %*
set "result=%errorlevel%"
echo.
if not "%result%"=="0" echo No se completo la publicacion. Lee el mensaje anterior.

for /f "usebackq delims=" %%A in (`powershell.exe -NoProfile -Command "Get-Date -Format 'yyyy-MM-dd HH:mm:ss'"`) do set "ts=%%A"
<nul set /p ="Completado %ts% "
pause
exit /b %result%