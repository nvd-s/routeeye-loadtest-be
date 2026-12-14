@echo off
cd /d "%~dp0"
call npm.cmd run e2e:modules
set "TEST_EXIT=%ERRORLEVEL%"
echo Module tests finished with exit code %TEST_EXIT%.
echo Opening the Playwright report. Press Ctrl+C to close the report server.
call npm.cmd run e2e:report
exit /b %TEST_EXIT%
