# Fase 7C.7 · MASTER WARNING

El widget interpreta en el navegador las lecturas compartidas de Nave, Vuelo, Ingeniería y Piloto. No abre otra conexión con el juego, no envía comandos y no requiere cambiar los perfiles ni las plantillas. Las alertas son criterios de NOVA, no instrucciones del juego.

## Probar sin modificar tu configuración

1. Abre [probar-cabina.bat](../probar-cabina.bat) y elige **4 · Polaris → 1 · DEMO → 1 · Solo este PC**. Este lanzador usa datos temporales y bloquea teclado, macros y OBS.
2. Abre [el panel temporal](http://127.0.0.1:18766/), entra en **MFD → Default** y selecciona **MANUAL** en **SHIP TRACKING** para quedarte en la pantalla de prueba.
3. En **DESIGN MFD → + PANTALLA**, busca **WIDGET LIBRARY → ALERTAS → MASTER WARNING** y pulsa **+ AGREGAR**. Puedes moverlo y cambiar su tamaño. Prueba con 4 × 7 celdas; el mínimo es 3 × 5.
4. En las propiedades, prueba **Escudos = 99** y prioridad **Polaris**. En **VISTA PREVIA** se usan ejemplos simulados y sin audio, incluso si el servidor está en LIVE.
5. Vuelve al editor, guarda el diseño temporal, cierra el editor y selecciona la nueva pantalla en **SCREEN**. Con una lectura DEMO de 92,5 % debes ver la alerta crítica de escudos. Pulsa **ACK** y comprueba que la alerta permanece visible y que el historial registra el reconocimiento.
6. Detén el servidor con **Ctrl+C**. El diseño de prueba se descarta. Para probar con la nave real, consulta [LIVE con perfiles temporales](phase-7c5.md). Para usar la configuración persistente, consulta [inicio con telemetría](phase-7c2.md). El inicio normal con `start.bat` no activa el lector.

## Cómo interpretar las señales

| Señal | Condición predeterminada | Nivel |
|---|---|---|
| Escudos globales | Menos del 20 % | Crítica |
| Integridad de la nave | Menos del 50 % | Crítica |
| Hidrógeno | Menos del 25 % | Aviso |
| Combustible Quantum | Menos del 20 % | Aviso |
| Oxígeno del piloto | Menos del 30 % | Aviso |
| Alimentación | Alerta de ingeniería MAJOR o MINOR, fija o intermitente | Crítica o aviso, respectivamente |
| Refrigeración | Mismo criterio que alimentación | Crítica o aviso |
| Tren de aterrizaje | Completamente extendido | Información, sin sonido |

Los cinco umbrales admiten enteros de 1 a 100. Una lectura igual al límite no dispara la alerta. En ingeniería, `OFF` no se interpreta como una avería. El contador indica cuántas de las ocho señales se pueden evaluar. Una lectura ausente o inválida no equivale a cero: si se pierde una alerta por falta de datos, el historial indica **Sin lectura**, no **Fin**.

La gravedad siempre manda. La prioridad por nave ordena los empates: Polaris favorece escudos e integridad; Reclaimer, refrigeración y alimentación; Vulture, integridad e hidrógeno; Prospector, alimentación y refrigeración; Corsair, combustible Quantum e hidrógeno. **AUTO** usa la nave detectada o el orden estándar si no la reconoce. Es independiente de **SHIP TRACKING** y no cambia de pantalla.

## Controles locales

- **ACK** reconoce todas las alertas activas de esta instancia. No las borra, no actúa sobre la nave ni afecta a otros dispositivos. Una escalada de aviso a crítica vuelve a pedir reconocimiento.
- **SONIDO OFF** activa el audio al tocarlo si el navegador lo permite. Suena un tono breve ante avisos o críticas nuevos. No repite el tono mientras persista la misma condición. Si reaparece, hay una espera de 30 segundos entre tonos de la misma regla, salvo escalada.
- **MUTE 2 MIN** silencia el audio sin ocultar alertas. **REANUDAR** termina el silencio antes de tiempo.
- **HISTORIAL** guarda hasta 40 eventos con hora local en la memoria de la pestaña, por perfil, pantalla, widget y configuración. No es un registro persistente. Al recargar se pierde.

Solo se evalúan muestras mientras la pantalla del widget está abierta. Al salir se apaga el sonido y hay que volver a habilitarlo. No se garantiza vigilancia con el navegador suspendido o el teléfono bloqueado.
