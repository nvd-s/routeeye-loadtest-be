@echo off
cd /d "%~dp0"
call npm.cmd run e2e
set "TEST_EXIT=%ERRORLEVEL%"
echo Full regression finished with exit code %TEST_EXIT%.
echo Opening the Playwright report. Press Ctrl+C to close the report server.
call npm.cmd run e2e:report
exit /b %TEST_EXIT%
