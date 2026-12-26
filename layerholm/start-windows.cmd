@echo off
rem Start Layerholm on Windows - a double-click is enough. Options: see start-windows.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-windows.ps1" %*
