@echo off
cd /d "%~dp0"
call npm.cmd run e2e:smoke:ui
if errorlevel 1 pause
