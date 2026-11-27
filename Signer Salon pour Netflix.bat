@echo off
title Signature de Salon pour Netflix
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sign-windows.ps1"
echo.
pause
