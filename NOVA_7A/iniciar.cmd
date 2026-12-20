@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
set "PYTHONPATH="
set "PYTHONHOME="
set "PYTHONNOUSERSITE=1"
set "VENV=.venv\Scripts\python.exe"
echo.
echo   NOVA DECK    /    7A    /    SOLO LECTURA
echo   Solo este PC. Sin teclas, sin acciones y sin cambios al juego.
echo   La telemetria y la frase de acceso se usan solo en memoria.
echo   Lee LEEME.txt para revisar privacidad, requisitos y soporte.
echo.
if exist "%VENV%" goto deps
echo Primera ejecucion. Se creara un entorno aislado en NOVA_7A.
echo Las bibliotecas se descargan desde PyPI. No se requieren permisos de administrador.
for %%V in (3.12 3.13 3.11 3.14) do (
  py -%%V -c "import struct,sys;sys.exit(struct.calcsize('P')!=8)" >nul 2>&1
  if not errorlevel 1 (
    py -%%V -m venv .venv
    if errorlevel 1 goto fail
    goto deps
  )
)
python -c "import struct,sys;sys.exit(not ((3,11)<=sys.version_info[:2]<=(3,14) and struct.calcsize('P')==8))" >nul 2>&1
if errorlevel 1 goto missing
python -m venv .venv
if errorlevel 1 goto fail
:deps
if not exist ".venv\nova-ready-1" goto install
"%VENV%" -c "import grpc, google.protobuf, fastapi, uvicorn, websockets" >nul 2>&1
if not errorlevel 1 goto launch
:install
"%VENV%" -m pip install --disable-pip-version-check --only-binary=:all: -r requirements.txt
if errorlevel 1 goto fail
"%VENV%" -m pip check
if errorlevel 1 goto fail
echo OK>".venv\nova-ready-1"
:launch
if "%~1"=="live" goto live
if "%~1"=="tests" goto test
"%VENV%" -m nova7a
if errorlevel 1 goto fail
exit /b 0
:live
"%VENV%" -m nova7a --live
if errorlevel 1 goto fail
exit /b 0
:test
"%VENV%" -m unittest discover -s tests -v
if errorlevel 1 goto fail
pause
exit /b 0
:missing
echo Instala Python 3.12 de 64 bits desde python.org con el lanzador py y vuelve a intentar.
pause
exit /b 1
:fail
echo Revisa el mensaje anterior. Usa Python 3.12 x64 y una carpeta con permisos de escritura.
pause
exit /b 1
