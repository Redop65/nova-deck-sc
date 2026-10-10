# Fase 0 — Regresión aislada y puerta de estabilidad DECK

## Ejecutar en Windows

En la raíz del proyecto, usando el entorno ya instalado:

```powershell
.venv\Scripts\python.exe -B -m pytest -q --tb=short -rx
```

Si faltan las herramientas de desarrollo, instalarlas una vez en ese entorno, sin instalar globalmente:

```powershell
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

Informe XML opcional, siempre fuera del repositorio:

```powershell
.venv\Scripts\python.exe -B -m pytest -q -rx --junitxml "$env:TEMP\nova-deck-phase0-results.xml"
```

No hay que abrir Star Citizen, OBS, el servidor real ni el navegador. `TestClient` hace peticiones en memoria, sin abrir un puerto. `-B` evita bytecode y `pytest.ini` desactiva la caché de pytest. Los JSON, backups, archivos `.tmp` e informes se generan bajo el directorio temporal del sistema. No usar un `--basetemp` dentro de este repositorio.

`start-test.bat` es un servidor interactivo en modo simulación, **no** esta suite aislada: su editor e importación siguen pudiendo escribir la configuración real. El argumento `--config` cambia solo botones, no la ruta de settings. No usar estos lanzadores como sustituto de las pruebas automatizadas.

## Capas de aislamiento

`tests/conftest.py` instala las protecciones antes de recolectar los casos:

1. Fixtures sintéticos e independientes en `tests/fixtures/`; no copias de los archivos reales ni credenciales reales.
2. `tmp_path` distinto por caso para botones, settings y backups. `app_factory` rechaza rutas que no pertenezcan al directorio temporal de ese caso.
3. Bloqueo de lectura/escritura de `config/` real mediante audit hook de Python. Escrituras fuera de TEMP, incluso bajo `tests/`, son rechazadas.
4. Bloqueo de la salida de bajo nivel del teclado y sustitución de los módulos pynput/OBS por constructores que fallan si se intenta usarlos sin un doble explícito.
5. Bloqueo de conexiones/bind/envíos UDP externos, incluso a OBS en localhost, y lanzamiento de subprocesos. Solo se permite el `socketpair` interno de la biblioteca estándar que Windows necesita para el bucle de eventos; no una conexión genérica a servicios locales.
6. Redirección del loader de settings durante el import de `app.main`, que construye una app global. Después se sustituye esa app por otra completamente temporal con simulación forzada.
7. Por defecto toda aplicación de tests tiene `force_test_mode=True`. Casos de dispatch pueden desactivarlo **únicamente con salidas inertes**; el bloqueo de bajo nivel y de red permanece activo.
8. Los controladores AFK se detienen al salir de cada app/caso, incluso cuando falla una aserción. Las pruebas de AFK usan callbacks que solo registran eventos en memoria.

Hay pruebas de las propias barreras: acceso real rechazado antes de abrir, salida de teclado rechazada, cliente OBS real rechazado y conexión local bloqueada. Se utilizan rutas reales únicamente para comprobar que el intento es denegado; no se abre, lee ni modifica su contenido.

Esto es un mecanismo preventivo para tests confiables, **no un sandbox de seguridad para código malicioso**. No introducir extensiones nativas, llamadas directas a `ctypes`/Win32, plugins externos ni subprocesos para eludir estas barreras. Si hicieran falta en el futuro, ejecutarlos en un entorno separado sin juego, OBS ni configuración privada.

## Cobertura de contratos

| Área | Regresión automática |
|---|---|
| Catálogo/perfiles | Listado, selección explícita, legacy, IDs por perfil, errores estructurales y botón inválido aislado. |
| Hotkeys | Parser, aliases, AltGr+Ñ/semicolon, errores y hold de Quantum de un segundo; sin inyección. |
| Macros | Persistencia, pasos, orden, hold, pausas, límites y serialización con hotkeys, usando dobles. |
| Editor | Crear, modificar, duplicar las tres clases de acción, mover/reordenar, borrar, conflictos de ID, datos inválidos y backup previo. |
| OBS | Ocho acciones, toggle en ambos estados, deshabilitado, timeout sanitizado y continuidad de comandos; cliente inerte. |
| Backup | Descarga sin contraseña, referencias de íconos, importación válida/legacy, rechazo sin sobrescritura, rollback y límite de 2 MB. |
| AFK | Ciclo en PC sin navegador, simulación, parada, persistencia de rango, aleatoriedad, compatibilidad del promedio legacy y rango inválido. |
| Varios clientes | Selección de perfiles y test flags independientes; catálogo compartido y concurrencia de catálogo con backup inerte. El backup concurrente real tiene un defecto documentado. |
| Seguridad local | Configuración/backups no servidos; bloqueo global de simulación no eludible por payload; password no expuesto. No es un pentest completo. |
| UI/tema/cabina | Hashes del HTML, JS, CSS y manifest; coherencia de IDs DOM, cinco temas, cuatro claves de preferencias y rutas estáticas. |
| Íconos | Archivo servido, path conservado al guardar, archivo ausente no invalida la acción. El fallback visual requiere además revisión de navegador. |

Las pruebas de frontend son estáticas, no una ejecución del navegador. Detectan cambios accidentales respecto de la línea base y nodos requeridos ausentes; no certifican el renderizado en todos los celulares. Las pruebas de API del editor no sustituyen una prueba táctil del formulario.

## Fallos esperados y cómo interpretarlos

Los casos `xfail(strict=True)` reproducen defectos preexistentes con entradas sintéticas. No son tests omitidos silenciosamente: aparecen identificados con `-rx`. Un `XPASS` hace fallar la suite, para exigir revisar la prueba y retirar la excepción tras corregir el defecto.

- `BASE-01`: dos backups con el mismo timestamp reutilizan nombre y temporal.
- `BASE-04`: tres estructuras inválidas de settings generan `AttributeError`.

`BASE-02` (última escritura gana) y `BASE-03` (modo AFK capturado al iniciar) tienen pruebas de caracterización que pasan precisamente porque documentan el comportamiento actual. **Pasar estas pruebas no equivale a cumplir los nuevos requisitos de concurrencia o de simulación por dispositivo.**

La excepción de timestamp usa reloj congelado y no depende de una carrera intermitente. La prueba positiva de catálogo concurrente usa un backup inerte expresamente; no afirmar que el editor completo ya es seguro para escrituras simultáneas.

## Puerta obligatoria antes de una modificación futura

1. Revisar estado Git, conservar cambios ajenos y respaldar configuración real fuera de los tests.
2. Ejecutar la suite completa con el comando anterior; ningún FAIL nuevo. Los XFAIL solo pueden ser los documentados, sin aumento automático de excepciones.
3. No reemplazar fixtures por archivos reales; mantener activo el bloqueo global y el aislamiento de importación.
4. Revisar el diff de `app/`, frontend, scripts y `buttons.json` frente al alcance aprobado.
5. Si se autoriza una modificación visual o separación de módulos JS, actualizar el contrato visual solo tras comprobar equivalencia y aprobar las capturas. No recalcular hashes para ocultar una regresión.
6. Ejecutar la siguiente revisión manual de UI con configuración sintética, salidas reemplazadas y simulación forzada. Nunca ejecutar hotkeys reales como parte del gate automatizado.
7. Guardar informe de resultados y explicar límites de verificación. No publicar configuraciones privadas junto al reporte.

### Checklist manual preparada para fases futuras (no ejecutada en Fase 0)

- Celular: 390×844 vertical y 844×390 horizontal; tablet: 768×1024 y 1024×768; escritorio: 1440×900. Probar también el dispositivo real que reportó los problemas de scroll.
- Navegación, scroll completo, segunda fila de Flight sin cortes ni superposición, texto/ícono/hotkey legibles y botones táctiles sin zoom accidental.
- Cinco temas, colores propios de botones, ícono ausente, pressed/success/error/disabled y preferencia cabina persistente.
- Pantalla completa cuando el navegador la admita, entrada/salida de cabina, formulario móvil de crear/duplicar/mover/borrar con confirmación.
- Recarga y orientación sin pérdida del perfil/tema; dos dispositivos con perfiles/páginas diferentes sin cambios cruzados.
- En futuras fases: un dispositivo DECK y otro MFD, preview sin dispatch, conflicto de edición visible y sin pérdida de cambios.

No existe todavía un servidor de preview separado que garantice todos estos controles de forma automática. Su preparación segura, con ambos archivos temporales y salidas inertes, debe aprobarse antes de ejecutar pruebas de navegador.
