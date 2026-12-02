@echo off
title Actualizador de CajaPOS
rem Ejecuta el actualizador de PowerShell solo para este proceso (no cambia la politica del sistema).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0actualizar_cajapos.ps1" %*
echo.
pause
