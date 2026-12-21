# Fase 7C.1 · Lector opcional de telemetría

Esta guía describe el lector interno. Desde [7C.2](phase-7c2.md) la vista MFD puede consultar un resumen de solo lectura cuando el lector está activo.

El inicio normal con `start.bat` equivale a `--telemetry off`. No pide una clave, no carga el SDK ni abre conexiones de telemetría. La activación dura una sesión. Al volver a iniciar NOVA normalmente queda apagada.

## Probar sin el juego ni perfiles personales

Desde PowerShell en la raíz de NOVA, con la instalación normal ya hecha, comprueba que tienes las carpetas locales `NOVA_7A` (incluido `nova7a/sdk.pb`) y `NOVA_7B`. El archivo de dependencias opcionales instala las bibliotecas de Python, no estos dos módulos. Para instalar las bibliotecas una sola vez en el entorno principal y ejecutar la comprobación:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-telemetry.txt
.\.venv\Scripts\python.exe -B -m tools.check_telemetry
```

Debe aparecer `OK - DEMO` con dos números de secuencia crecientes y el cierre del lector. Esta comprobación usa el ciclo de vida de FastAPI, archivos sintéticos temporales, TEST LOCK y el simulador gRPC local de 7B en un puerto efímero. No abre una página web, no necesita una frase real y termina sola. El número 6 que verifica corresponde al catálogo sintético de acciones, no a instrumentos instalados.

## Iniciar NOVA con el lector

Cierra antes cualquier otro servidor NOVA que use la misma configuración. Elige **uno** de estos comandos. En ambos casos el panel se limita a este PC en `http://127.0.0.1:8765`. Los comandos incluyen `--test-mode` para impedir salidas reales de DECK. La selección de telemetría no activa ese bloqueo por sí sola. A diferencia de la comprobación anterior, aquí el editor y la importación siguen operando sobre los archivos normales.

Con datos ficticios, sin juego:

```powershell
.\.venv\Scripts\python.exe -B -m app.main --host 127.0.0.1 --test-mode --telemetry demo
```

Para usar el juego local, sigue los ajustes indicados en `NOVA_7A/LEEME.txt`: `Local Services Access = Local Only`, `Game Telemetry = Yes` y `Game Telemetry Actions = No`. Los datos de depuración son opcionales. No hace falta iniciar por separado los paneles de 7A ni 7B.

```powershell
.\.venv\Scripts\python.exe -B -m app.main --host 127.0.0.1 --test-mode --telemetry live
```

Introduce **solo la Game Telemetry Passphrase** en la [ventana local de Windows](../README.md#conectar-live-en-windows). No uses la contraseña de la cuenta RSI ni guardes la frase en comandos, JSON o capturas. El lector usa la frase en memoria y solo la recuerda entre sesiones si lo solicitas en Windows. El cliente se limita a `127.0.0.1:2942`; no abras ese puerto en el router.

Con el nivel de registro INFO, busca `Recibiendo telemetría simulada` o `Recibiendo telemetría del juego` en la consola. El mensaje de inicio por sí solo no confirma lecturas. **DECK y el diseñador MFD se ven igual**. Para terminar, usa Ctrl+C.

## Si no llegan datos

- `UNAVAILABLE`: comprueba las carpetas de 7A/7B, el descriptor del SDK y las dependencias en el entorno principal.
- `OFFLINE`, `LIMIT` o `STALE`: las lecturas no están disponibles. El cliente reintenta automáticamente con espera progresiva y avisa una vez por interrupción. No sustituye los datos reales por simulados.
- `AUTH`: revisa la frase. `DENIED`: revisa los permisos del servicio. `SCHEMA`: revisa la compatibilidad del SDK. Vuelve a probar en la ventana o reinicia el lector si ya estaba conectado. No se repiten solicitudes rechazadas.
- `ERROR`: el lector se detuvo. Comprueba la demo aislada. El resto de NOVA sigue disponible.

## Contrato interno

Una aplicación FastAPI mantiene como máximo una tarea lectora, compartida entre dispositivos y perfiles. Al apagarla se cancela la lectura y se cierra el simulador si corresponde. No hay un segundo servidor web, conexiones gRPC por navegador ni reenvío al motor de acciones. El cliente 7A solo consulta `TelemetryStream` y, si está disponible, `ListTriggerableActions` para contar entradas. No ejecuta las acciones del catálogo ni compara con los perfiles personales.

Desde el bucle asíncrono de la aplicación, `app.state.telemetry.snapshot()` devuelve una copia independiente. `source` distingue `NONE`, `DEMO` y `SC`; `status = LIVE` significa que el flujo está vigente, incluso en demo. `receivedAt` es la hora UTC de recepción en el PC, no la hora del juego. `age` está en milisegundos. `total`, `attempts`, `hz` y `count` son diagnósticos del lector.

`data` solo contiene los campos seleccionados por 7A/7B. El progreso Quantum (`progress`) es un cálculo desde la primera distancia observada, no el progreso oficial de toda la ruta. Los campos ausentes no representan ceros. Tras 3 segundos sin lecturas nuevas, una desconexión o el cierre, no se entrega la última muestra como vigente. No se escriben lecturas, frases ni estados del servicio en perfiles, diseños, datos manuales o backups.
