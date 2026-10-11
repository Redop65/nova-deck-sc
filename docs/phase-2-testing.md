# Fase 2 — Checklist reproducible y pruebas aisladas

Documento histórico. Para el catálogo persistido y el runner actual de 62 contratos, utilizar [el checklist de Fase 3](phase-3-testing.md); Vulture sin pantallas ya no hereda Operations.

Este procedimiento no utiliza `config/buttons.json`, `config/settings.json` ni backups personales. No ejecutes `start.bat` para pruebas automáticas. `start-test.bat` bloquea acciones, pero utiliza configuración personal: **no es el entorno aislado de esta revisión**.

## 1. Suite Python (automatizada)

Desde PowerShell en la carpeta del proyecto, con el entorno ya instalado:

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider
```

`tests/conftest.py` instala las barreras antes de importar la aplicación. Los archivos generados van exclusivamente a TEMP; acceder a `config/`, inyectar teclas, abrir conexiones externas —incluido OBS en localhost— o lanzar subprocesos hace fallar la prueba. No desactives esas barreras para solucionar una prueba fallida. No hay Node, React ni nuevas dependencias.

## 2. Navegador con servidor temporal (contratos JS y comprobaciones de interfaz)

Inicia **una sola instancia** de este preview:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --port 18765
```

Abre:

- `http://127.0.0.1:18765/__preview__/contracts`: debe terminar en **42 PASSED / 0 FAILED**. Ejecuta los 20 contratos del núcleo y los 22 de navegación/ciclo de vida, con transporte, DOM, almacenamiento y temporizadores inertes. No carga `app.js` ni llama API.
- `http://127.0.0.1:18765/`: interfaz real servida desde FastAPI, utilizando solamente perfiles de ejemplo temporales. Debe mostrar TEST LOCK y prueba obligatoria. Los botones deben indicar SIMULATED.

El preview copia los fixtures, **no tus archivos**. Además del bloqueo del servidor, impide la salida nativa de teclado/OBS, conexiones salientes y escrituras fuera de TEMP. Sus rutas de contratos son explícitas y no permiten explorar carpetas. Ctrl+C detiene el servidor, cancela su AFK/acciones temporales y elimina el directorio temporal durante una salida normal. Un cierre forzado puede dejar una carpeta `nova-deck-preview-*` en TEMP; nunca contiene configuración personal.

## 3. Checklist manual en Windows y navegador

Registrar navegador/versión, tamaño/orientación y resultado de cada caso. Esta lista es reproducible; **las casillas no afirman que se probaron equipos físicos**.

- [ ] Una sola instancia de servidor, misma URL/origen para toda la prueba. No arrancar también el servidor normal contra los mismos archivos.
- [ ] DECK carga sus perfiles/páginas/botones e íconos, sin BOOT ERROR. Revisar la consola: módulos `.js` locales con MIME JavaScript, sin imports 404, errores de sintaxis o CORS.
- [ ] Quantum, macro de MobiGlas a mapa y REC devuelven SIMULATED, una vez por toque; no se abre Star Citizen ni OBS para esta prueba.
- [ ] Cambiar página DECK; alternar DECK/MFD 20 veces. Al volver, sigue la misma página. No aparecen botones duplicados ni nuevas acciones por navegar.
- [ ] MFD muestra nombre del modo, perfil, pantalla, aviso EN DESARROLLO y contenedor vacío. No debe mostrar valores de telemetría ni widgets.
- [ ] Elegir Vulture/Operations en MFD, volver a DECK y regresar a MFD. Perfil y pantalla siguen elegidos. Recargar: mismo modo/pantalla.
- [ ] Abrir editor DECK, escribir un nombre sin guardar, cambiar MFD/DECK: mismo borrador, sin enviar comandos. Cerrar el editor sin guardar. Recargar descarta el borrador, como antes.
- [ ] En el preview, activar AFK **simulado**, alternar vistas y comprobar que su cuenta continúa. Detenerlo explícitamente en DECK. No probar AFK real.
- [ ] Activar CABIN en DECK y MFD. El selector de modo y los controles de perfil/pantalla necesarios siguen accesibles; EXIT CABIN funciona. FULL depende del navegador.
- [ ] En horizontal corto, desplazar la zona principal hasta la última fila. Ni botones ni texto quedan atrapados detrás de la barra inferior. MFD y DECK conservan su desplazamiento en memoria por separado.
- [ ] Abrir dos pestañas: A en DECK/Default/Combat, B en MFD/Vulture/Operations. Cambiar B y recargar A: A sigue con su navegación. Una pestaña nueva hereda la última elección local una vez; después es independiente.
- [ ] Cambiar tema en DECK y volver a MFD: tipografía, contraste y acento coherentes. Los colores individuales de los botones DECK no cambian.
- [ ] Probar editor/duplicado/mover/exportación/importación **solo en el preview**. Un JSON inválido y un conflicto de revisión no reemplazan el fixture válido; se conserva el comportamiento de la suite anterior.

## 4. Celular/tablet físicos en LAN confiable — pendiente de ejecución

Detén primero el preview local; inicia otra vez con acceso LAN explícito:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --host 0.0.0.0 --port 18765
```

Busca la IPv4 del adaptador WiFi/Ethernet activo del PC (Configuración de red o `ipconfig`). Abre `http://IP_DEL_PC:18765` desde el celular/tablet en la misma red. Si Windows solicita permiso para Python, utiliza únicamente **Redes privadas**. No habilites redes públicas ni reenvíes puertos en el router. No abras otra instancia de este preview en el mismo puerto.

- [ ] Android/Chrome físico: carga ES modules y MFD; prueba vertical/horizontal, scroll, selector y recarga.
- [ ] iPhone/iPad/Safari físico: misma revisión; FULL puede no estar disponible. No confundir limitación de pantalla completa con fallo del modo cabina.
- [ ] Celular A en DECK y tablet B en MFD simultáneamente. Cambios de modo/perfil/página/pantalla en A no cambian B.
- [ ] Tablet/segundo monitor: legibilidad, zonas táctiles y barra inferior sin recortes.
- [ ] Suspender/reactivar dispositivo: puede perder la conexión WiFi; al recuperar/reabrir mantiene sus preferencias. No se implementó reconexión/estado de conexión en vivo.
- [ ] Acceso directo en pantalla de inicio y pantalla completa: validar en el navegador real. HTTP LAN tiene restricciones distintas de localhost/HTTPS.

## 5. Límites de lo validado

El [informe](phase-2-results.md) separa pruebas automatizadas, interacción en el navegador del PC y verificaciones pendientes. Ajustar tamaños de ventana **no certifica** Chrome Android, Safari iOS, gestos táctiles, Firewall, OBS ni hotkeys dentro de Star Citizen.

La recuperación ante importación/render MFD fallidos se prueba con dobles en los contratos JS; no se eliminan archivos ni se inyectan errores en una instalación personal. Las salidas reales del juego/OBS y los scripts de instalación con doble clic quedan para una revisión manual voluntaria fuera del entorno automatizado.
