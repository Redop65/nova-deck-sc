# 7C.8A · Motor de vuelo de solo lectura

Con la [telemetría opcional](phase-7c1.md) activa, abre en el PC
[el resumen ampliado](http://127.0.0.1:8765/api/mfd/telemetry?flight=1).
Es una respuesta JSON para comprobar los datos, no una pantalla nueva.
No se necesita una segunda instancia de NOVA. La consulta no inicia la telemetría,
no cambia la frecuencia ni envía órdenes. Conserva las restricciones de origen,
red y sesión de la ruta MFD. Sin permiso o con el lector desactivado devuelve 404.

## Cómo interpretar la respuesta

La consulta habitual sin `flight=1` no cambia. La opción se puede combinar con
`instrument=telemetry-flight`. En la raíz, `source` distingue **DEMO** (simulador)
de **SC** (juego); `status: LIVE` significa que llegan datos, no que procedan
necesariamente del juego. `receivedAt` es la recepción en el PC (UTC), `age` su edad en ms.

El bloque `flight` solo aparece con un personaje sentado, en partida, fuera de
menús y con instrumentos disponibles. Se omite a partir de 1 s sin una muestra nueva,
antes del umbral general de 3 s. Si falta el bloque, descarta las estimaciones
anteriores. Un campo `null` no equivale a cero.

- **measured**: lecturas del SDK antes del redondeo de pantalla. Velocidad y vertical
  en m/s, rumbo en grados, altitud y radar en m, densidad en kg/m³, fuerzas G,
  H₂, Quantum, salida y reserva de boost como fracciones de 0 a 1. Incluye estado
  del tren, VTOL, transformación, luces, aterrizaje, viaje Quantum, proximidad y
  ajustes de vuelo. En `settings`, `enabled` significa que se puede cambiar el
  ajuste en el juego; `active` indica si está actuando. NOVA solo los lee.
  Un mensaje o campo opcional ausente no se rellena. Para escalares no opcionales
  de protobuf no se puede distinguir la omisión de un cero o falso explícito.
- **calculated**: resultados sobre muestras consecutivas, no señales del SDK.
- **estimated**: proyecciones si se mantienen las condiciones observadas.
  No representan la capacidad máxima de la nave, una detección de obstáculos
  ni una autorización de aterrizaje. No activan teclas, avisos ni automatismos.

| Resultado | Interpretación |
| --- | --- |
| `speedChangeMps2` | Cambio de rapidez en m/s², no aceleración vectorial ni fuerza G. |
| `meanVerticalMps` | Velocidad vertical media ponderada por tiempo; positivo al subir. |
| `headingRateDegS` | Giro en grados/s por el arco más corto. Un salto de 180° es ambiguo. |
| `terrainClosureMps` | Disminución de la altura radar en m/s; positivo al acercarse al terreno. |
| `segmentDistanceM` | Integral de rapidez por trapecios desde el inicio del tramo válido, no desplazamiento ni coordenadas. Se reinicia si falta rapidez. |
| `hydrogenPctPerMin` | Puntos porcentuales de depósito consumidos por minuto, no litros. |
| `stopSeconds`, `stopDistanceM` | Tiempo y recorrido si continúa la desaceleración observada: v/a y v²/(2a). |
| `terrainSeconds` | Altura radar dividida por la tasa de acercamiento, solo con descenso vertical compatible. |
| `hydrogenSeconds` | Autonomía al consumo observado, no alcance en distancia. |

## Historial y límites

El lector calcula una sola vez por trama nueva, independientemente de las consultas.
Guarda solo muestras numéricas en RAM, como máximo 30 s o 1201 muestras, lo que
ocurra primero. `samples` y `spanMs` describen esta ventana, no el tramo acumulado.
`clock` vale `game` si hay tiempo de juego positivo en milisegundos; si no,
`monotonic` usa la recepción local, que puede incluir fluctuaciones de red.
No se envían tramas, nombres de asiento, historial ni credenciales en el bloque.

Los duplicados no renuevan la lectura. Un hueco de secuencia, tiempo no creciente,
pausa superior a 1 s, cambio de reloj, nave, puesto, modo maestro, estado Quantum,
aterrizaje, evento de personaje o reconexión inicia otro tramo. En tierra, con
estado de aterrizaje desconocido o durante el tránsito Quantum no se proyectan
tendencias. La altitud radar se filtra entre 0 y 10 000 000 m; solo se usan valores
positivos para estimar la aproximación.

Las tendencias de vuelo necesitan al menos 1 s. Para proyectar se comparan dos
mitades de la ventana: sus tasas deben coincidir dentro del 25 % de la mayor
magnitud. Frenado y descenso requieren al menos 0,5 m/s² y 0,5 m/s respectivamente,
con un horizonte máximo de 60 s. Para terreno se exige además descenso actual y
coherencia de la velocidad vertical media con el radar. El relieve futuro se desconoce.
Para H₂ se requieren al menos 15 s de consumo estable. Una subida, una caída de
más de 2 puntos en una muestra, una lectura inválida o un cambio de boost reinicia
esa observación. Estos umbrales son criterios de NOVA, no garantías del juego.

## Repetir la validación sin juego

En la raíz del proyecto, con las dependencias de pruebas y telemetría instaladas:

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider tests/test_flight_computer.py
.\.venv\Scripts\python.exe -B -m tools.check_telemetry
```

La primera prueba usa trayectorias sintéticas y la API aislada. La segunda espera
un cálculo de vuelo por gRPC en DEMO, con bloqueo de acciones y datos temporales.
Para contrastar después en LIVE, comprueba en vuelo sostenido que `source` sea
`SC`, que aumente `spanMs` y que al salir del asiento desaparezca `flight`.
No es necesario editar perfiles ni activar acciones del SDK.
