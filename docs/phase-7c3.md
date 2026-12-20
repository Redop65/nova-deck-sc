# Fase 7C.3 · Instrumentos nativos del diseñador MFD

## Probar sin tocar perfiles

Con las [dependencias opcionales y carpetas de 7A y 7B](phase-7c1.md) instaladas, ejecuta desde PowerShell en la raíz de NOVA:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --telemetry-demo --port 18766
```

Abre [el panel de prueba](http://127.0.0.1:18766/) y selecciona **MFD**, perfil **Default**, pantalla **Instrumentos 7B**. El simulador empieza en vuelo. El destino y el tiempo restante pueden estar vacíos. Para ver un ejemplo de salto Quantum y de alertas, abre **DESIGN MFD → VISTA PREVIA**. Los ejemplos del editor son estáticos y se identifican como simulados. La demo usa configuración temporal y TEST LOCK. Ciérrala con Ctrl+C.

## Crear una pantalla permanente

1. En NOVA normal, abre **MFD → DESIGN MFD** y revisa **Perfil de diseño**. El diseñador puede conservar un borrador anterior. Usa **+ PANTALLA** si quieres mantener separadas tus otras pantallas.
2. En **WIDGET LIBRARY → TELEMETRÍA // 7B**, pulsa **+ AGREGAR** en cada instrumento que necesites. También puedes combinarlos con acciones, listas y datos manuales.
3. Selecciona **Variante independiente**. Al agregar se propone una posición para cada una de las cinco variantes. Mueve y cambia tamaños por separado. En PC arrastra **MOVER** y **TAMAÑO**. En pantallas táctiles usa flechas, **ANCHO ±**, **ALTO ±** o las coordenadas y **APLICAR POSICIÓN**. El mínimo es 3 × 4 celdas; se recomiendan 4 × 7. Si falta espacio, amplía la grilla o utiliza **UBICACIÓN SEGURA**. En pantallas estrechas las tarjetas pueden apilarse o crecer para mantener legibles los valores.
4. Personaliza el nombre, descripción, acento y presentación. Revisa **VISTA PREVIA**, regresa al editor y pulsa **GUARDAR DISEÑO**. La validación y el backup previo son los habituales. Convertir un widget manual con registros en un instrumento requiere confirmar el archivo de esos datos. Agregar una tarjeta nueva evita esa conversión.
5. Pulsa **CERRAR EDITOR** y elige la pantalla guardada en **SCREEN**. Con el inicio normal se verá «Sin telemetría». Para recibir datos sigue los [pasos de conexión al juego o al celular](phase-7c2.md). El lector es independiente de TEST MODE.

## Qué muestra cada tarjeta

| Instrumento | Lecturas |
|---|---|
| Vuelo | Velocidad, brújula, altitud, radar, velocidad vertical, G, tren, VTOL, luces y reserva de boost. |
| Nave | Diagrama de escudos con una, dos o cuatro caras, integridad, combustibles, puertas, bloqueo y modo. |
| Ingeniería | Alimentación de nueve sistemas y diez indicadores. Los avisos graves y menores se distinguen por texto y color. |
| Navegación Quantum | Estado, destino, ubicación, distancia, tiempo restante, carga, calibración y combustible. El porcentaje se **calcula desde la primera distancia observada**, no desde el origen real del viaje. |
| Piloto | Pulso, salud, oxígeno, nutrición, hidratación, temperatura, presión, gravedad, entorno y datos de la zona. |
| Diagnóstico | Frecuencia gRPC reciente, antigüedad de muestra, FPS, latencia, pérdida, CPU, GPU, render, VRAM y contadores. Algunas lecturas requieren datos de depuración. El catálogo no indica qué acciones están disponibles en el asiento actual. |

## Lectura, privacidad y almacenamiento

- La franja y las tarjetas comparten una sola consulta por vista activa y el lector del PC. El perfil cambia el diseño, no la nave que proporciona los datos. Las copias de un instrumento comparten la lectura. No hay una conexión por tarjeta.
- **JUEGO**, **DEMO · SIMULADO** y **VISTA PREVIA · Simulado** identifican el origen. Un guion indica que falta la lectura. Al desconectar, caducar una muestra o abandonar la vista, los valores desaparecen. El editor no consulta el juego.
- Por defecto no se publica telemetría en la LAN. Si habilitas `--telemetry-lan`, los dispositivos con acceso al panel pueden solicitar cualquiera de los seis grupos. Ubicación, destino, jurisdicción y CrimeStat solo se incluyen para conexiones de bucle local del PC. Usa únicamente una red privada de confianza. No hay login.
- `GET /api/mfd/telemetry` conserva el resumen de 7C.2. El parámetro repetible `instrument` acepta hasta seis identificadores registrados: `telemetry-flight`, `telemetry-ship`, `telemetry-engineering`, `telemetry-quantum`, `telemetry-pilot` y `telemetry-diagnostics`. Las lecturas se filtran en el servidor y no contienen la frase de acceso.
- Los instrumentos son de versión 1 y solo lectura. El diseño se guarda en `mfd.json` al confirmar, incluido en los backups habituales. Ni las lecturas ni el gráfico temporal se guardan en el perfil, en `mfd-data.json` ni en el navegador. No hay migración. Para volver a una versión sin estos tipos, conserva un respaldo anterior.
