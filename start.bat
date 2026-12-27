@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PORT=8765"
set "VENV_PY=.venv\Scripts\python.exe"
if exist "runtime\python.exe" set "VENV_PY=runtime\python.exe"
set "TELEMETRY_ARG="
set "MISSION_TEXT="
set "OFFLINE=NO"
set "NOVA_UEX=0"
set "NOVA_OFFLINE=0"
set "OPEN_BROWSER=ASK"
set "TEST_ARG="
set "MODE_LABEL=MODO NORMAL"
set "CHECK_ONLY=NO"
set "MODE=MENU"
set "DEMO_SOURCE=--telemetry-demo"

:parse_args
if "%~1"=="" goto :args_done
if /I "%~1"=="--browser" set "OPEN_BROWSER=YES"
if /I "%~1"=="--no-browser" set "OPEN_BROWSER=NO"
if /I "%~1"=="--normal" set "MODE=NORMAL"
if /I "%~1"=="--test-mode" set "TEST_ARG=--test-mode"
if /I "%~1"=="--live" set "MODE=LIVE"
if /I "%~1"=="--mission-text-lan" set "MISSION_TEXT=YES"
if /I "%~1"=="--private-missions" set "MISSION_TEXT=NO"
if /I "%~1"=="--demo" set "MODE=DEMO"
if /I "%~1"=="--check" set "CHECK_ONLY=YES"
if /I "%~1"=="--offline" set "OFFLINE=YES"
if /I "%~1"=="--uex" set "NOVA_UEX=1"
if /I "%~1"=="--shortcut" goto :create_shortcut
shift
goto :parse_args

:args_done
if not defined MISSION_TEXT if not defined TEST_ARG set "MISSION_TEXT=YES"
if "%OFFLINE%"=="YES" set "NOVA_OFFLINE=1"
rem Explicit simulation always wins, regardless of argument order.
if defined TEST_ARG if "%MODE%"=="MENU" set "MODE=TEST"
if defined TEST_ARG if "%MODE%"=="NORMAL" set "MODE=TEST"
title NOVA DECK // SC
echo.
echo ============================================================
echo   NOVA DECK // SC - INICIO PARA WINDOWS
echo ============================================================
echo.

if not exist "%VENV_PY%" (
  echo [ERROR] Falta el entorno virtual de NOVA DECK.
  echo.
  echo Solucion: ejecuta install.bat y espera a que finalice.
  goto :fail
)

if not "%MODE%"=="MENU" goto :selected
if "%CHECK_ONLY%"=="YES" goto :selected
:menu
if "%NOVA_UEX%"=="1" echo [UEX] Habilitado tambien para NORMAL en esta sesion.
"%VENV_PY%" -B -X utf8 -m app.launcher
set "SELECTION=%errorlevel%"
if "%SELECTION%"=="0" exit /b 0
if "%SELECTION%"=="11" set "MODE=NORMAL"
if "%SELECTION%"=="12" set "MODE=LIVE"
if "%SELECTION%"=="13" set "MODE=DEMO"
if "%SELECTION%"=="14" set "MODE=TEST"
if "%SELECTION%"=="16" (
  set "MODE=DEMO"
  set "DEMO_SOURCE=--demo-quantum"
)
if "%SELECTION%"=="17" (
  if "%OFFLINE%"=="YES" (
    echo [UEX] No disponible en modo sin conexion.
  ) else (
    set "NOVA_UEX=1"
  )
  goto :menu
)
if "%MODE%"=="MENU" goto :fail

:selected
if "%MODE%"=="LIVE" (
  set "TELEMETRY_ARG=--telemetry live --telemetry-lan"
  if "%MISSION_TEXT%"=="YES" (
    set "TELEMETRY_ARG=--telemetry live --telemetry-lan --mission-text-lan"
    echo [LIVE] Textos de misiones visibles en la red privada.
  )
  if defined TEST_ARG (
    set "MODE_LABEL=LIVE - TELEMETRIA SOLO LECTURA - TEST LOCK"
    echo [LIVE] TEST LOCK: no se envian teclas ni comandos OBS.
  ) else (
    set "MODE_LABEL=LIVE - TELEMETRIA SOLO LECTURA + CONTROLES NORMALES"
    set "NOVA_UEX=1"
    if "%OFFLINE%"=="YES" (
      echo [UEX] Solo cache local.
    ) else if exist "config\.offline" (
      echo [UEX] Solo cache local.
    ) else (
      echo [UEX] Mercado y catalogo habilitados.
    )
    echo [LIVE] El panel puede enviar teclas y controlar OBS. Solo red privada.
    echo [LIVE] No uses automatizacion del juego ni macros prohibidas.
  )
  echo [LIVE] En el juego: Local Services Access = Local Only, Game Telemetry = Yes.
  echo [LIVE] Game Telemetry Actions = No. Ingresa la frase del juego en la ventana de NOVA.
)
if "%MODE%"=="TEST" (
  set "TEST_ARG=--test-mode"
  set "MODE_LABEL=MODO PRUEBA - NO ENVIA TECLAS NI OBS"
)
if "%MODE%"=="DEMO" (
  set "PORT=18766"
  set "TEST_ARG=--test-mode"
  set "MODE_LABEL=DEMO - DATOS SIMULADOS - PERFILES TEMPORALES"
  goto :dependencies
)
if not exist "config\buttons.json" (
  echo [ERROR] No existe config\buttons.json.
  echo Restaura el archivo desde GitHub o desde un backup valido.
  goto :fail
)

if not exist "config\settings.json" (
  if not exist "config\settings.example.json" (
    echo [ERROR] No existe config\settings.json ni su plantilla.
    goto :fail
  )
  copy /Y "config\settings.example.json" "config\settings.json" >nul
  echo [INFO] Se creo config\settings.json desde la plantilla.
)

:dependencies
echo [1/4] Validando Python y dependencias...
"%VENV_PY%" -c "import fastapi, uvicorn, pynput" >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Faltan dependencias o el entorno esta danado.
  echo Solucion: ejecuta update.bat. Si continua, ejecuta install.bat.
  goto :fail
)

if "%MODE%"=="LIVE" goto :reader
if not "%MODE%"=="DEMO" goto :port
:reader
"%VENV_PY%" -B -X utf8 -c "import grpc, NOVA_7B.telemetry" >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Falta el lector de telemetria. Reinstala NOVA o, desde el codigo fuente:
  echo "%VENV_PY%" -m pip install -r requirements-telemetry.txt
  goto :fail
)
:port
echo [2/4] Comprobando el puerto %PORT%...
powershell -NoProfile -Command "if (Get-NetTCPConnection -State Listen -LocalPort %PORT% -ErrorAction SilentlyContinue) { exit 1 }" >nul 2>nul
if errorlevel 1 (
  echo [ERROR] El puerto %PORT% ya esta siendo usado por otro programa.
  echo Puede que NOVA DECK ya este abierto en otra ventana.
  echo Revisa con: netstat -ano ^| findstr :%PORT%
  goto :fail
)

echo [3/4] Detectando la red local...
set "LOCAL_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$ip=''; try{$udp=New-Object Net.Sockets.UdpClient;$udp.Connect('8.8.8.8',53);$ip=$udp.Client.LocalEndPoint.Address.IPAddressToString;$udp.Close()}catch{}; if(-not $ip){foreach($a in [Net.Dns]::GetHostAddresses($env:COMPUTERNAME)){if($a.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork -and $a.IPAddressToString -notlike '127.*' -and $a.IPAddressToString -notlike '169.254.*'){$ip=$a.IPAddressToString;break}}}; if($ip){$ip}"`) do set "LOCAL_IP=%%I"
if not defined LOCAL_IP set "LOCAL_IP=IP_DEL_PC"

set "NETWORK_CATEGORY="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$profiles=Get-NetConnectionProfile -ErrorAction SilentlyContinue; foreach($p in $profiles){if($p.IPv4Connectivity -ne 'Disconnected'){$p.NetworkCategory;break}}"`) do set "NETWORK_CATEGORY=%%I"

echo [4/4] Preparando servidor...
echo.
echo ------------------------------------------------------------
echo   ESTADO:  %MODE_LABEL%
echo   PC:      http://localhost:%PORT%
echo   CELULAR: http://%LOCAL_IP%:%PORT%
echo ------------------------------------------------------------
echo.
echo Abre la URL CELULAR desde un equipo conectado a la misma WiFi.
echo Deja esta ventana abierta. Pulsa Ctrl+C para detener NOVA DECK.
echo.
echo [FIREWALL] Permite Python solo en redes PRIVADAS.
echo No abras el puerto en el router, no uses DMZ y no habilites
echo la regla para redes publicas.
if /I "%NETWORK_CATEGORY%"=="Public" (
  echo.
  echo [ADVERTENCIA] Windows detecta la red activa como PUBLICA.
  echo Cambiala a PRIVADA antes de conectar el celular.
)
echo.

if /I "%CHECK_ONLY%"=="YES" (
  echo [OK] Diagnostico completado. NOVA DECK esta listo para iniciar.
  exit /b 0
)

if "%OFFLINE%"=="YES" goto :browser
if "%MODE%"=="LIVE" goto :browser
if defined TEST_ARG goto :browser
"%VENV_PY%" -B -X utf8 -m app.updates --startup
if "%errorlevel%"=="10" exit /b 0

:browser
if /I "%OPEN_BROWSER%"=="ASK" (
  choice /C SN /N /M "Abrir NOVA DECK en el navegador del PC? [S/N]: "
  if errorlevel 2 (set "OPEN_BROWSER=NO") else set "OPEN_BROWSER=YES"
)
if /I "%OPEN_BROWSER%"=="YES" set "BROWSER_ARG=--browser"
if not "%OPEN_BROWSER%"=="YES" set "BROWSER_ARG="

echo Iniciando servidor...
if "%MODE%"=="DEMO" goto :demo
"%VENV_PY%" -B -X utf8 -m app.main --host 0.0.0.0 --port %PORT% %TEST_ARG% %TELEMETRY_ARG% %BROWSER_ARG%
set "SERVER_EXIT=%errorlevel%"
goto :finished
:demo
if "%OPEN_BROWSER%"=="YES" start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 30;$i++){try{$r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%PORT%/api/status' -TimeoutSec 1; if(($r.Content | ConvertFrom-Json).force_test_mode){Start-Process 'http://127.0.0.1:%PORT%/';break}}catch{}; Start-Sleep -Milliseconds 500}"
"%VENV_PY%" -B -X utf8 -m tools.preview --host 0.0.0.0 --port %PORT% --cockpit all %DEMO_SOURCE%
set "SERVER_EXIT=%errorlevel%"
:finished
echo.
if "%SERVER_EXIT%"=="0" (
  echo NOVA DECK se detuvo correctamente.
) else (
  echo [ERROR] NOVA DECK se cerro con codigo %SERVER_EXIT%.
  echo Revisa los mensajes anteriores o la seccion Troubleshooting del README.
)
pause
exit /b %SERVER_EXIT%

:create_shortcut
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0create-shortcut.ps1"
exit /b %errorlevel%

:fail
echo.
pause
exit /b 1
