# Fase 7C.2 · Telemetría en el MFD original

Desde [7C.3](phase-7c3.md) la demo también incluye la pantalla temporal **Instrumentos 7B**. La misma consulta permite solicitar lecturas adicionales para las tarjetas visibles. Con `--telemetry-lan` los dispositivos de la red privada pueden consultar esos indicadores, excepto la ubicación, destino, jurisdicción y CrimeStat.

Elige **MFD** en el selector habitual. Si la sesión tiene acceso al lector, sobre los widgets verás una franja con seis lecturas del PC: velocidad (m/s), escudos (%), alimentación de motores (ON/OFF), estado del motor Quantum, pulso (lpm) y FPS del cliente. Los FPS dependen de que el juego informe datos de depuración. Un guion indica un campo ausente; `0` y `OFF` son lecturas válidas.

**DEMO · Simulado** identifica el simulador y **JUEGO** identifica el lector del juego. El estado «Conectado» acompaña a la fuente. La nave activa en el juego y el perfil elegido en el panel pueden ser distintos. Cambiar de perfil no modifica la sesión del juego ni la navegación de otros dispositivos. La franja no agrega widgets al diseñador, no ocupa celdas y tampoco rellena campos manuales.

## Probar sin usar tus perfiles

Requiere las carpetas 7A/7B y las [dependencias opcionales de 7C.1](phase-7c1.md). Desde la raíz del proyecto en PowerShell:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --telemetry-demo --port 18766
```

1. Abre [NOVA de prueba](http://127.0.0.1:18766/), selecciona **MFD** y comprueba que cambia la velocidad. El panel usa perfiles temporales y bloquea teclado y OBS.
2. Abre **DESIGN MFD** y **VISTA PREVIA**. La franja no debe aparecer. Pulsa **CERRAR EDITOR** para recuperar las lecturas.
3. Vuelve a DECK. No debe aparecer ningún dato del juego en el panel lateral de DECK.
4. Para una prueba desde el celular en una red privada de confianza, detén la demo con Ctrl+C y repite el comando agregando `--host 0.0.0.0`. Usa `http://IP_DEL_PC:18766/`. En esta demo de red solo se comparten datos ficticios. Al cerrar se eliminan las configuraciones temporales.

## Con el juego

Cierra el servidor anterior que use tu configuración. Sigue la [guía de conexión local](phase-7c1.md) para la frase de telemetría. Mantén el servicio del juego en **Local Only** y las acciones desactivadas. Para comprobar las lecturas desde el PC:

```powershell
.\.venv\Scripts\python.exe -B -m app.main --host 127.0.0.1 --test-mode --telemetry live
```

Abre [el MFD del PC](http://127.0.0.1:8765/), elige **MFD** y compara las lecturas con el juego. Si quieres compartir el resumen con el celular, detén primero esa sesión y usa:

```powershell
.\.venv\Scripts\python.exe -B -m app.main --host 0.0.0.0 --test-mode --telemetry live --telemetry-lan
```

En el celular abre `http://IP_DEL_PC:8765/` usando la IP privada del PC. **No hay login.** Usa solo una red privada de confianza. Los dispositivos con acceso al panel pueden leer el resumen compartido y usar el editor. No abras ni reenvíes puertos al exterior. `--test-mode` bloquea las salidas reales de DECK, pero el editor sigue operando sobre los archivos habituales. La frase se ingresa solo en la ventana del PC, nunca en el celular.

Sin `--telemetry-lan` la lectura se limita a la interfaz local del PC. Usa `127.0.0.1` o `localhost`. El parámetro de red no cambia el enlace gRPC del juego. El inicio normal con `start.bat` permanece sin telemetría.

## Funcionamiento y fallos

- El catálogo MFD anuncia `telemetryAvailable` solo cuando la sesión tiene acceso. La vista consulta `GET /api/mfd/telemetry` sin caché, aproximadamente dos veces por segundo, sin solicitudes simultáneas. El servidor solo envía la fuente, el estado, la hora de recepción, la antigüedad en milisegundos y los seis campos permitidos. La consulta no altera revisiones, backups ni datos manuales.
- El lector gRPC es único por aplicación. Al entrar en DECK, abrir el diseñador o esconder la pestaña, se cancelan las consultas de esa vista y se borran sus lecturas. Al regresar se pide una muestra nueva.
- El panel descarta datos vencidos a los tres segundos, al perder la conexión o si el lector informa un error. No sustituye datos reales por simulaciones. Si reinicias el servidor en otro modo, pulsa **RELOAD MFD** para volver a consultar la disponibilidad.
- Para repetir los contratos del navegador, abre [las pruebas de la demo](http://127.0.0.1:18766/__preview__/contracts). Los contratos usan datos de prueba y no envían acciones.
