@echo off
setlocal
start "" /wait "%~dp0Audiobookshelf-QOL.exe" --restore
exit /b %ERRORLEVEL%
