@echo off
cd /d "%~dp0"
if not exist "%~dp0update.ps1" (echo Khong thay update.ps1 trong thu muc nay & pause & exit /b)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" & pause & exit /b
