@echo off
setlocal
call "%~dp0start.bat" --uex %*
exit /b %errorlevel%
