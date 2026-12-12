@echo off
rem Builds (first time) and starts the CPU sensor helper as administrator.
rem Windows asks for approval because CPU temperature needs admin rights.
cd /d "%~dp0"
set "EXE=%~dp0helpers\cpu-sensors\bin\Release\net9.0-windows\CpuSensors.exe"
if not exist "%EXE%" dotnet build "%~dp0helpers\cpu-sensors" -c Release
if not exist "%EXE%" (echo Build failed: "%EXE%" not found. & pause & exit /b 1)
echo Starting "%EXE%" as administrator...
powershell -NoProfile -Command "try { Start-Process -Verb RunAs -FilePath $env:EXE -ErrorAction Stop } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 (echo Could not start the helper. & pause & exit /b 1)
echo Started. Keep the helper window open while streaming.
timeout /t 3 >nul
