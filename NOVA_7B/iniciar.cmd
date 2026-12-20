@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0.." || exit /b 1
set "PYTHONPATH="
set "PYTHONHOME="
set "PYTHONNOUSERSITE=1"
set "PYTHONUTF8=1"
set "RUN=NOVA_7A\.venv\Scripts\python.exe"
echo NOVA DECK / 7B   -   MFD LOCALES DE SOLO LECTURA
if not exist "%RUN%" goto missing
if "%~1"=="tests" goto test
"%RUN%" -B -m NOVA_7B %1
if errorlevel 1 goto fail
exit /b 0
:test
"%RUN%" -B -m unittest NOVA_7B.test_mfd -v
if errorlevel 1 goto fail
pause
exit /b 0
:missing
echo Ejecuta DEMO.bat de la fase 7A primero para preparar Python.
:fail
echo Comprueba que NOVA_7A y NOVA_7B esten juntas en la carpeta principal.
pause
exit /b 1
