@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if exist "runtime\python.exe" set "PY=runtime\python.exe"
if not exist "%PY%" (
  echo Instala NOVA DECK primero.
  pause
  exit /b 1
)
"%PY%" -B -X utf8 -m app.updates
pause
