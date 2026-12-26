# Fase 7C.5 · Cabinas y prueba de telemetría LIVE

## Probar la Polaris sin editar perfiles

1. Comprueba la instalación de NOVA y sus [dependencias de telemetría 7A/7B](phase-7c1.md). Para DEMO no necesitas abrir el juego.
2. Para LIVE, en el PC del juego configura **Local Services Access = Local Only**, **Game Telemetry = Yes** y **Game Telemetry Actions = No**, según la guía incluida en `NOVA_7A/LEEME.txt`. La información de rendimiento es opcional. Ocupa el asiento desde donde quieras comparar las lecturas.
3. Haz doble clic en **[probar-cabina.bat](../probar-cabina.bat)**. Selecciona **4 · Polaris → 2 · LIVE → 1 · Solo este PC**. Para un celular o tablet, elige en el último paso **2 · PC y red privada** solo en una red de confianza. Para simular, selecciona **1 · DEMO** al elegir la fuente.
4. LIVE pide la **Game Telemetry Passphrase** en la [ventana de Windows](../README.md#conectar-live-en-windows). No uses la contraseña de tu cuenta. El guardado opcional es independiente de los perfiles temporales.
5. Abre [http://127.0.0.1:18766/](http://127.0.0.1:18766/) en el PC o `http://IP_DEL_PC:18766/` en la red privada. Entra en **MFD → Default**. En **SCREEN** selecciona **Polaris // Puente** o **Polaris // Sistemas**. Si el navegador recuerda otra pantalla o perfil, selecciona estos valores manualmente.
6. En LIVE busca **JUEGO · Conectado** y compara velocidad, rumbo y escudos con el juego. Un guion significa que falta la lectura. En DEMO verás **DEMO · Simulado**. La selección de nave elige una distribución, no verifica ni cambia la nave del juego. El simulador no reproduce específicamente las características de cada nave.
7. Cierra con **Ctrl+C**. Para cambiar de fuente, vuelve a abrir el lanzador y recarga el navegador. La fuente es común a la sesión del servidor. El diseñador y las vistas previas siguen usando ejemplos locales, nunca el flujo del juego.

El lanzador usa un directorio temporal con perfiles de prueba y sin controles preseleccionados. Los cambios se descartan al cerrar. **TEST LOCK** impide enviar teclado, macros u OBS reales aunque la telemetría sea LIVE. No hay cambio automático a DEMO si falla el lector. Si aparece «Clave rechazada», reinicia con la frase correcta; si aparece «Sin conexión», revisa el servicio local y los [estados del lector](phase-7c1.md).

**Red:** el juego solo se consulta en el PC por `127.0.0.1:2942`. No compartas ese puerto. El panel no tiene login; la opción de red comparte la interfaz y el editor temporales. Para el celular usa solo WiFi privado y el puerto del panel. Las lecturas remotas omiten ubicación, destino, jurisdicción y CrimeStat. No expongas NOVA a internet.

## Qué incluye cada cabina

**Puente** reúne Vuelo, Nave y Navegación Quantum. **Sistemas** reúne Ingeniería, Piloto y Diagnóstico. Las otras dos pantallas usan registros manuales. Desde la fase 8A, la [computadora de minería](../README.md#computadora-de-minería-fase-8a) de la Prospector también muestra el modo del operador cuando hay telemetría.

| Nave | Operaciones y controles opcionales | Segundo puesto manual |
|---|---|---|
| Vulture | Salvage: casco, RMC, materiales de construcción y depósito | Bodega: procesado, cajas, estiba y entrega |
| Prospector | Minería: zona, mineral, masa y composición | Refinería: extracción, inertes, proceso y recogida |
| Polaris | Mando: guardia, misión, puestos y torpedos declarados | Hangar: salida, recuperación, nave y servicio |
| Corsair | Exploración: sector, escalas, puntos de interés y bitácora | Superficie: vehículo, equipo, carga y recogida |
| Reclaimer | Salvage: tripulación, recuperación y materiales | Bodega: procesado, descarga y relevo |

No se calculan cantidades, capacidades ni estados de hangar a partir de la telemetría. Marcar una lista no acciona sistemas.

## Guardar en NOVA normal

En **MFD → DESIGN MFD → SHIP TEMPLATES** elige **Plantilla de nave** y un perfil existente. Opcionalmente vincula hasta 12 controles de ese perfil a la primera pantalla manual. En la aplicación normal, fuera de TEST MODE, pulsar esos controles sí puede ejecutar acciones. Revisa las cuatro pantallas con **PREVISUALIZAR PLANTILLA** y usa **INCORPORAR PLANTILLA** solo si quieres guardar. Se crea un respaldo y se añaden cuatro pantallas editables con cinco variantes cada una. Las copias reciben numeración independiente. Se mantienen la [plantilla anterior de Reclaimer](phase-7c4.md) y la opción manual de 6A.

`start.bat` sigue iniciando sin lector. Para utilizar LIVE con tus configuraciones persistentes en lugar de las temporales, sigue la [guía de inicio de NOVA con telemetría](phase-7c2.md). No abras dos servidores sobre los mismos archivos.

### Alternativa por PowerShell, con perfiles temporales

Usa **uno** de estos comandos en la raíz del proyecto:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --cockpit polaris --telemetry-demo --port 18766
.\.venv\Scripts\python.exe -B -m tools.preview --cockpit polaris --telemetry-live --port 18766
```

Puedes sustituir `polaris` por `vulture`, `prospector`, `corsair` o `reclaimer`. Para compartir LIVE en tu LAN privada añade `--host 0.0.0.0 --telemetry-lan`. Sin el segundo parámetro la lectura LIVE se limita al propio PC.
