@echo off
setlocal
chcp 65001 >nul
title Contar palabras y caracteres de los EPUB
where node.exe >nul 2>&1
if errorlevel 1 (
  echo No se encuentra Node.js. Instala Node.js o ejecuta este archivo en la PC de Libros.
  pause
  exit /b 1
)
node.exe "%~dp0tools\count-epubs.cjs" %*
set "result=%errorlevel%"
echo.
pause
exit /b %result%
