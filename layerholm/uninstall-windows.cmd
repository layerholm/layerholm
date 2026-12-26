@echo off
rem Remove Layerholm on Windows - a double-click is enough. Options: see uninstall-windows.ps1
rem (one line with exit: this file is deleted afterwards)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-windows.ps1" %* & exit /b
