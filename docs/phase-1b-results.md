# Fase 1B — Shared Core Architecture

Fecha: 10 de octubre de 2026. Rama: `codex/shared-core-phase-1b`, basada en `f989af6` de Fase 1A.

## 1. Validación inicial y alcance

Antes de modificar código se revisaron ramas, historial y los informes de Fase 0/Fase 1A; la suite aislada dio **167 passed**, sin fallos ni XFAIL. Git solo mostraba la personalización anterior de `config/buttons.json` (371 líneas añadidas, 258 eliminadas). Los hashes de los dos JSON personales y las copias privadas de Fase 0 coincidían con la línea base. No se hicieron stash, reset, migraciones ni descartes.

La autorización actual limita Fase 1B a extracción del núcleo: **sustituye el alcance más amplio del plan histórico `phase-1-plan.md`**, que incluía un shell. Aquí no hay shell MFD, selector DECK/MFD, widgets, nuevos layouts, sincronización en tiempo real ni estado de conexión en vivo. No se publicó ni fusionó nada en GitHub. Las ramas de Fase 0 y Fase 1A se conservan.

Se preparó y comunicó la lista de revisión manual antes de modificar código. No se ejecutaron Star Citizen, OBS real ni navegadores/dispositivos reales en esta fase.

## 2. Arquitectura resultante

```text
app/
├── main.py                  # ensamblado FastAPI + adaptadores HTTP actuales
├── services/
│   ├── __init__.py
│   ├── actions.py           # ActionService, ActionError
│   └── validation.py        # validate_action, sin ejecución
├── config.py / models.py    # catálogo y esquema actual, sin migración
├── keyboard.py / obs.py / afk.py  # ejecutores y planificador originales
└── persistence.py / cancellation.py / backup.py / settings.py
frontend/
├── index.html               # únicamente cambia la carga del script
└── assets/
    ├── app.js               # DECK: arranque, render, editor, cabina, temas
    ├── core/
    │   ├── api.js           # requestJson + requestDownload
    │   ├── actions.js       # IDs de catálogo, AFK y cancelación
    │   ├── preferences.js   # instancia de storage del navegador
    │   ├── feedback.js      # textos/clases/timers existentes
    │   └── utils.js         # funciones puras y constantes existentes
    └── styles.css / themes.css   # intactos
tests/
├── conftest.py / fixtures/  # barreras y datos sintéticos intactos
├── test_shared_actions.py
├── test_frontend_modules.py
├── frontend_contracts.js   # contratos JS con transporte/DOM/storage inertes
└── test_*                  # toda la regresión anterior
config/                     # sin cambios de esta fase
docs/phase-1b-results.md
```

No se crean carpetas MFD vacías, endpoints adicionales, registros de widgets ni archivos de configuración nuevos. La persistencia de Fase 1A permanece en su lugar: no se renombra solo por estética.

### Coordinación compartida del backend

`ActionService` recibe las instancias existentes de catálogo, store, teclado, OBS, AFK, cancelación y lock de parada. Los nombres anteriores en `app.state` son alias a **las mismas instancias**, no motores adicionales. No hay dependencia de FastAPI, DOM ni navegación en el servicio.

```text
/api/commands → ActionService.execute(profile_id + button_id)
                    ├─ store coordinado → definición del catálogo
                    ├─ validate_action → contrato Pydantic + todas las teclas
                    ├─ política de simulación / generación de cancelación
                    └─ keyboard.send / send_sequence u obs.execute (una vez)
/api/afk → ActionService.set_afk → AfkController existente
/api/actions/cancel + cierre → ActionService.cancel → AFK + teclado + OBS
```

El perfil + ID es la referencia compartida; no se permite ejecutar una definición de acción recibida directamente desde una vista futura. Los campos extra del payload anterior siguen siendo ignorados por su modelo; no reemplazan teclas o macros del catálogo.

`validate_action` se reutiliza al cargar catálogo, guardar desde editor y ejecutar. Sigue usando `ButtonInput` y `parse_combo`; conserva límites y compatibilidad legacy. Los botones inválidos siguen aislados, no se reescribe el catálogo al diagnosticarlos.

Se conservan exactamente los locks de teclado/macros (también AFK), el lock OBS y las generaciones de cancelación. No se añade un lock global que prohíba concurrencia antes permitida entre teclado y OBS, ni cola/reintentos nuevos. AFK conserva F2, pausas/rango y ejecución en PC. El servicio coordina su política, no reemplaza su hilo por otro scheduler.

Una cancelación captura/invalida la misma generación y drena todos los ejecutores; un fallo conserva el bloqueo. Solicitudes obsoletas no obtienen un token nuevo después de una parada. La parada permanece fuera del pool AnyIO de comandos. Cierre del servidor mantiene `resume=False`. El bloqueo forzado de prueba sigue aplicado tanto en fachada como en cada controlador.

### Núcleo del frontend

Los módulos no ejecutan peticiones ni acciones al importarse. Las fábricas reciben dependencias por instancia, sin compartir una selección global:

| Módulo | Responsabilidad |
|---|---|
| `api.js` | HTTP, errores normalizados, descarga, `If-Match` y actualización solo tras guardado exitoso; nunca reintenta conflictos/acciones. |
| `actions.js` | Una petición por invocación explícita, captura sincrónica de perfil/ID/prueba, AFK y parada; no recibe teclas/macros arbitrarias. |
| `preferences.js` | Las cuatro claves existentes y el storage inyectado, sin eventos de sincronización ni peticiones al servidor. |
| `feedback.js` | Clases firing/active/success/error, mensajes TX/ACK, toast 2.800 ms, limpieza 230 ms y haptic actual de pulsación; no ejecuta acciones. |
| `utils.js` | Slug, tipo legacy, íconos locales, paletas/temas y parseo/formato del rango AFK; sin estado de navegación. |

DECK conserva sus listeners y un solo poll AFK. Editor/render/cabina/temas permanecen en `app.js`; no se reescribe la interfaz entera. El cliente de comandos ahora usa el manejo de errores del transporte común, incluyendo mensajes legibles para errores Pydantic o respuestas no JSON.

El **único cambio HTML** es `<script type="module" src="/assets/app.js?v=1b-shared-core"></script>` en lugar de la entrada clásica con `defer`. Los módulos ya difieren la carga hasta tener DOM disponible. La nueva URL evita usar la entrada vieja; el servidor aplica `no-cache, must-revalidate` también a `/assets/core/*.js`. Todas las importaciones son relativas/locales y acíclicas. No se agrega CSS ni dependencia de CDN/build/Node/React.

### Independencia por dispositivo

Selección de perfil/página sigue local al cliente, no hay endpoint de selección global. `nova-deck-profile`, `nova-deck-test`, `nova-deck-cockpit` y `nova-deck-theme` se conservan; página continúa en memoria como antes. No se introduce aún persistencia de modo/pantalla MFD.

Dos dispositivos tienen storages independientes, pero dos pestañas del mismo navegador/origen comparten valores persistidos al recargar. No se ha cambiado ese comportamiento. Para pantallas distintas en un mismo PC, Fase 2 debe definir también identidad/preferencia por instancia o pestaña. No usar selección global en backend para resolverlo.

AFK, efectos sobre el PC, catálogo y settings son compartidos. Los conflictos conservan revisión/ETag global y borrador. Datos operacionales futuros requieren un repositorio separado con revisiones y procedencia; no se agregan datos simulados presentados como telemetría.

## 3. Compatibilidad comprobada

`POST /api/commands` conserva `button_id` obligatorio, `profile_id="default"`, `test_mode=false` y las tres respuestas:

| Tipo | Campos de respuesta, además de `ok`, `button`, `action_type`, `test_mode` |
|---|---|
| hotkey | `keys`, `hold_ms` |
| macro | `steps`, `macro` con `keys`, `hold_ms`, `delay_after_ms` |
| obs | `obs_action` |

Sin cambio de formatos JSON ni API nueva: desconocido `404`, deshabilitado/cancelado `409`, validación/teclado fallido `422`, OBS fallido `503`, catálogo estructural inválido `500`. `PersistenceError` sigue llegando a su handler de Fase 1A. El cuerpo de error sigue siendo `detail`; Pydantic valida el request antes del servicio.

Se comprueban igualdad de payloads completos servicio/API, esquema OpenAPI sin campos nuevos, cada dispatch una vez, IDs por perfil, hold Quantum, pausas y orden, errores independientes y continuación posterior. La configuración sigue siendo la fuente de verdad. El ACK confirma procesamiento, no recepción por Star Citizen ni estado real de la nave.

## 4. Archivos modificados

| Grupo | Archivos |
|---|---|
| Backend existentes | `app/main.py`, `app/config.py` |
| Backend nuevos | `app/services/__init__.py`, `actions.py`, `validation.py` |
| Frontend existentes | `frontend/assets/app.js`, `frontend/index.html` (solo script de carga) |
| Frontend nuevos | `frontend/assets/core/{api,actions,preferences,feedback,utils}.js` |
| Tests existentes | `tests/test_api.py`, `tests/test_deck_contracts.py` (contrato de módulos/loader) |
| Tests nuevos | `tests/test_shared_actions.py`, `test_frontend_modules.py`, `frontend_contracts.js` |
| Documentación | `README.md`, este informe |

No modificados: ambos JSON personales, respaldos privados, CSS/temas, manifest, íconos, ejecutores de teclado/OBS/AFK, modelos, mecanismos de persistencia/cancelación, scripts Windows, dependencies, conftest y fixtures. La referencia visual no se recalcula: el test normaliza exclusivamente la línea autorizada del loader y compara el resto con el hash original de Fase 0.

## 5. Resultados de pruebas

Suite Python completa: **199 passed, 0 failed, 0 errors, 0 skipped, 0 xfailed**. Las 167 pruebas de Fase 1A permanecen; se añadieron 23 casos de núcleo compartido y 9 de módulos frontend. Varias ejecuciones verdes, incluyendo extracción de backend sola y suite final.

```powershell
.venv\Scripts\python.exe -B -m pytest -q --tb=short -rx --junitxml "$env:TEMP\nova-deck-phase1b-20261010-results.xml"
```

El XML se genera solo en TEMP. Las barreras de `conftest.py` siguen prohibiendo config real, escritura fuera de TEMP, salida nativa y red/procesos externos. Dobles obligatorios para dispatch; no se pulsaron teclas, enviaron macros reales ni conectó OBS. Pruebas de persistencia, rollback, recuperación y revisiones se mantienen intactas.

**Suplemento JavaScript: 20 contratos aprobados, cero fallos**, en un runtime V8 aislado de herramientas, sin agregar Node al proyecto. `tests/frontend_contracts.js` expone `runFrontendContracts({api, actions, preferences, feedback, utils})`, con exports de los cinco módulos enlazados. Todos los transportes, Headers, storage, nodos, timers y haptics usados son dobles. No importa `app.js`, no usa fetch real y no abre un navegador.

Para esa ejecución las importaciones/exportaciones se enlazaron en un harness de pruebas; se verificó también sintaxis de módulos/entrada sin invocar el bootstrap. Esto **no prueba el loader ES nativo de cada navegador**. El suplemento no forma parte del comando pytest, ni se presenta como 219 casos de una sola suite. Se conserva su fuente reutilizable sin introducir un runtime adicional para Windows/CI; un runner JS de CI futuro necesita aprobación separada.

Contratos JS: fábricas inertes, referencias capturadas antes de await, ausencia de reintentos, wire AFK/parada, borrador vs revisión nueva, cinco escritores protegidos, conflicto/missing revision sin recarga oculta, normalización de errores, descarga, storages independientes, cuatro claves legacy, utilidades/rango, textos/clases/timings y composición de clientes/feedback. Pytest verifica además rutas locales, MIME JavaScript, revalidación, grafo acíclico, DOM y único bootstrap/listener/poll.

### Integridad personal

SHA-256 conservados:

- `buttons.json`: `2e08e823592fceb3976b8eb7b46ef172eba8f323c2a59ca3dc194881cb439514`.
- `settings.json`: `e1daad4be8230c632f9e3d122a7549041893417cf24f24ed8948c45f8e138bae`.

Las copias `config/backups/phase0-20261010/` coinciden byte a byte y quedan privadas. El diff personal de buttons sigue fuera del commit técnico; no se exportaron credenciales ni preferencias del navegador. CSS, themes, manifest e íconos/scripts Windows no tienen diferencias.

## 6. Riesgos y revisión manual pendiente

No se declara aprobada ninguna prueba física/visual:

| Prueba preparada | Estado / qué verificar |
|---|---|
| Star Citizen, ventana enfocada y privilegios equivalentes | **Pendiente.** N, Quantum B hold 1 s, AltGr+Ñ/semicolon y macro F1→500 ms→F2. ACK no basta para certificar recepción. |
| Cancelación y teclas retenidas | **Pendiente física.** Cancelar hold/macro, comprobar modificadores liberados; no reinicio automático y fallo informado si no se confirma parada. |
| AFK y pantalla móvil apagada | **Pendiente.** Ciclo en PC, rango aleatorio, conflicto de modo, confirmación de parada compartida y nuevos comandos explícitos tras parar. |
| OBS WebSocket real | **Pendiente.** Ocho acciones, nombres de escena/input/fuente, error si OBS cerrado, prueba sin efectos y cancelación durante llamada. El paquete OBS estaba ausente localmente; no se instalaron dependencias. |
| Celular vertical/horizontal | **Pendiente.** Loader ES sin errores de consola, scroll/segunda fila, tipografía/íconos, cabina, cinco temas, fullscreen y editor/duplicado/mover/borrar. |
| Tablet/desktop y varios dispositivos | **Pendiente.** Misma legibilidad/estructura, perfiles/páginas distintos sin cambios cruzados, conflicto de guardado conserva borrador y única acción por pulsación. |
| Actualización con pestaña vieja | **Pendiente.** Recargar entrada y dependencias, evitar despliegue parcial y confirmar que no quedan módulos 404/MIME incorrecto. |

La revisión visual debe prepararse con ambas configuraciones temporales y simulación forzada; los lanzadores interactivos actuales usan archivos personales y **no son un sandbox de pruebas**. Las pruebas de juego/OBS real son una etapa manual consciente con respaldo previo y sin ejecutarlas dentro de la suite. No se proporciona ni ejecuta una restauración automática de configuraciones privadas.

Límites que continúan: una instancia/worker por configuración, editores externos no cooperantes, cancelación cooperativa (no deshace efectos ya enviados), disco/OS puede impedir recuperación/liberación, revisión global conservadora, LAN confiable sin login y metadatos de versión históricos aún sin unificar. La extracción no soluciona esos límites ni promete aislamiento ante código de extensión arbitrario. No hay plugins ejecutables ni evaluación de código del JSON.

Los módulos añaden pocas peticiones de archivos locales al arranque, sin timers ni animaciones nuevos. Requieren navegador con módulos ES y servir por HTTP; abrir `index.html` por `file://` no es una instalación soportada. Rendimiento/renderizado en dispositivos y cache durante actualización parcial siguen pendientes de validación real.

## 7. Propuesta de Fase 2 — no iniciada

1. Aprobar los resultados y preparar un preview seguro con ambos archivos temporales, simulación forzada y cero ejecución durante render/editor; ejecutar el gate manual de módulos/DECK.
2. Separar ciclo de vida DECK (mount/unmount y limpieza de listeners/timers) del shell, con suite actual como gate. No duplicar cliente de acciones, controladores ni polling.
3. Agregar selector DECK/MFD y una pantalla MFD vacía explicativa, sin widgets/telemetría. DECK por defecto; fallo de presentación MFD vuelve a DECK sin cerrar el motor compartido.
4. Definir preferencias versionadas privadas por modo/instancia para perfil/pantalla/layout; conservar claves DECK existentes y contemplar dos pestañas/monitores en un mismo navegador. No guardar modo global en servidor.
5. Verificar celular/tablet/desktop, dos dispositivos en modos distintos, retorno a DECK, caché, editor y políticas de cancelación. Incorporar contratos nuevos sin eliminar las regresiones actuales.

Widgets, layouts persistentes, datos operacionales con procedencia y recuperación, y conexión en vivo requieren fases posteriores y autorización propia. No se crea `mfd-layouts.json` ni se cambia el formato de backup ahora. No se inicia Fase 2, selector ni publicación automáticamente.
