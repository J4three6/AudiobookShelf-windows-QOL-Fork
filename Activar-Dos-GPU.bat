@echo off
setlocal
chcp 65001 >nul
title Activar las dos GPU para indexar EPUB
node.exe "%~dp0tools\configure-epub-gpus.cjs"
set "result=%errorlevel%"
echo.
pause
exit /b %result%
