@echo off
cd /d "%~dp0web"
powershell.exe -NoProfile -File ".\scripts\setup-smtp.ps1"
pause
