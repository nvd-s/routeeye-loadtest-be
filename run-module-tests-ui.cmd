@echo off
cd /d "%~dp0"
call npm.cmd run e2e:modules:ui
if errorlevel 1 pause
