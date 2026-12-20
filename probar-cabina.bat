@echo off
setlocal
cd /d "%~dp0"
title NOVA DECK // Cabina temporal - TEST LOCK
set "PY=.venv\Scripts\python.exe"
if exist "runtime\python.exe" set "PY=runtime\python.exe"
if not exist "%PY%" (
  echo Falta el entorno de NOVA. Ejecuta install.bat primero.
  pause
  exit /b 1
)
"%PY%" -B -c "import fastapi, uvicorn, grpc, NOVA_7B.telemetry"
if errorlevel 1 (
  echo Revisa NOVA_7A y NOVA_7B. Instala las dependencias opcionales con:
  echo "%PY%" -m pip install -r requirements-telemetry.txt
  pause
  exit /b 1
)
echo NOVA DECK // Prueba temporal. No guarda cambios en tus perfiles.
echo Cierra con Ctrl+C antes de cambiar de fuente.
"%PY%" -B -X utf8 -m tools.preview --choose-cockpit --port 18766
if errorlevel 1 (
  pause
  exit /b 1
)
