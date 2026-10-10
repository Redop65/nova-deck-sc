# Fase 1A — Estabilización del núcleo: resultados

Fecha: 10 de octubre de 2026. Rama: `codex/core-stability-phase-1a`.

## Alcance y control de cambios

Fase 1A implementada exclusivamente: persistencia, validación, conflictos y seguridad de simulación/cancelación. No hay MFD, selector Dual Mode, widgets ni estado de conexión en vivo. No se agregó React, Node, una base de datos ni dependencias nuevas.

La línea base aprobada quedó confirmada localmente como `0b6fa46` en `codex/dual-mode-phase-0`, sin incluir la configuración personal. Fase 1A parte de ese commit en otra rama. No se publicaron commits, no se fusionaron ramas ni se crearon releases en GitHub.

La política AFK se documentó primero en `phase-1a-safety.md` y se aprobó explícitamente: conflicto informado y parada compartida confirmada desde TEST MODE.

## 1. Problemas corregidos

| Problema | Solución comprobada |
|---|---|
| BASE-01: backups que colisionaban | Timestamp + UUID, creación atómica exclusiva que no sustituye un backup existente, temporales únicos y locks compartidos. El reloj congelado ya genera copias distintas. |
| BASE-04: estructuras inválidas de settings | Validador común para raíz/secciones/valores, fallback seguro con aviso y sin reescritura. OBS devuelve diagnóstico sin revelar valores sensibles. Se conservan los puertos/timeouts legacy como texto numérico. |
| BASE-02: última edición ganaba silenciosamente | Revisión opaca HMAC de la pareja de archivos; lectura y ETag bajo lock, `If-Match` obligatorio en CRUD/importación/rango AFK. `428` si falta y `412` si es obsoleto, sin escribir ni crear backup. |
| Restauración parcial o pérdida ante error | Importación validada antes de guardar, journal privado con snapshots exactos, reemplazos atómicos y rollback de ambos archivos. Se conserva también la ausencia previa de settings. |
| Interrupción del proceso durante importación | Journal preparado antes del primer reemplazo; recuperación al iniciar o acceder a configuración, antes de servir datos. Si falla, conserva el journal y bloquea operaciones. |
| Edición externa durante recuperación | Verificación de todos los hashes antes de restaurar cualquier archivo. Un contenido ajeno al snapshot/transacción no se sobrescribe automáticamente. |
| Caché que dependía solo del mtime | Comprobación adicional del contenido; una edición con fecha preservada invalida el catálogo y la revisión. |
| BASE-03: AFK real devuelto ante solicitud de prueba | Conflicto `409` al cambiar modo de un ciclo activo; parada/reinicio explícitos, sin convertir silenciosamente ciclos de otro dispositivo. |
| Acciones pendientes que escapaban a la parada | Generaciones de cancelación, captura al entrar en el comando y propagación al ejecutor. Las solicitudes y pasos antiguos no se ejecutan después de reabrir la salida. |
| Teclas retenidas ante error/cancelación | Hold/pausa interrumpibles, liberación de todas las teclas propias en `finally`, registro de fallos y reintento. Si falla una liberación, bloquea la salida; no ignora los modificadores restantes. |
| Parada retrasada por el pool de comandos | Endpoint de cancelación asíncrono con ejecución separada del pool AnyIO de comandos, comprobado con un solo worker ocupado. |

La revisión usa una clave aleatoria por proceso para no publicar un hash directo de settings con password. Cambia tras reiniciar el servidor; las pestañas deben recargar antes de editar. No se insertan campos de revisión en los JSON personales.

## 2. Persistencia y recuperación

Todos los escritores HTTP de configuración coordinan backup + mutación bajo los mismos locks; lectores de catálogo, exportación, settings y OBS cooperan con ellos. Los archivos temporales son hermanos del destino, se vacían/sincronizan antes de reemplazarlo y no truncan el original. Los backups usan una operación sin sobrescritura incluso si el nombre ya existe.

La importación de dos JSON **no** se presenta como una operación atómica única del sistema operativo. Utiliza un journal `.transaction-*.json` bajo `backups/`: mientras existe, la transacción se considera pendiente; eliminarlo es la marca de finalización. Ante una interrupción se vuelve a los bytes anteriores, sin reanudar una operación incompleta.

Si el almacenamiento impide restaurar, se conserva el journal y la copia de seguridad. Si hay una modificación externa desconocida, no se intenta revertirla. Se devuelve “Recuperación pendiente”, sin servir una pareja posiblemente inconsistente ni autorizar nuevas escrituras. Solucionar permisos/disco y reiniciar; una edición externa requiere comparación/restauración manual conservando primero todas las copias.

Los journals y backups completos pueden contener password OBS; base64 **no** es cifrado. Permanecen privados, ignorados por Git y fuera de archivos estáticos. La descarga normal sigue omitiendo esa contraseña.

## 3. Simulación y cancelación

- `--test-mode` bloquea teclado, macros, OBS y AFK tanto en la ruta HTTP como dentro de los servicios. Se probó también la llamada directa a servicios forzados.
- TEST MODE del navegador solo simula sus nuevas acciones. Al activarlo se solicita confirmación para detener acciones compartidas del PC. Rechazar la confirmación deja explícitamente advertido que un AFK real u otros comandos pueden continuar.
- `POST /api/actions/cancel` detiene AFK, invalida generaciones pendientes, interrumpe holds/pausas y espera la liberación/terminación de ejecutores. No escribe configuración.
- Si no puede confirmar la parada, responde `503` y mantiene la salida bloqueada. `/api/status` informa `action_output_blocked`; un comando real se rechaza con `409`, mientras uno simulado sigue siendo seguro. Reintentar la parada para completar la liberación.
- Una parada exitosa permite **nuevas solicitudes explícitas**, no reanuda comandos, pasos ni AFK anteriores. Otros dispositivos pueden enviar nuevas acciones reales si el servidor no está en prueba; no es una pausa global persistente.
- Las acciones OBS ya enviadas no se deshacen. Se cancelan las pendientes, también entre las consultas y mutaciones de acciones compuestas. Una llamada en curso puede necesitar su timeout; no se confirma falsamente una parada mientras siga ocupada.
- AFK conserva F2, su rango aleatorio, funcionamiento en PC sin pantalla móvil y persistencia de intervalo. El cambio aprobado afecta únicamente transiciones de modo y parada segura.

## 4. Archivos modificados

| Grupo | Archivos |
|---|---|
| Backend existentes | `app/main.py`, `config.py`, `settings.py`, `backup.py`, `keyboard.py`, `obs.py`, `afk.py` |
| Backend nuevos | `app/persistence.py`, `app/cancellation.py` |
| Frontend funcional | `frontend/assets/app.js`: revisiones de borrador, confirmación/parada, mensajes y captura de perfil/modo al pulsar |
| Tests existentes | `test_api.py`, `test_backup.py`, `test_afk.py`, `test_settings.py`, `test_keyboard.py`, `test_deck_contracts.py`, `test_configuration_contracts.py`, `test_obs_contracts.py` |
| Tests nuevos | `tests/test_persistence_safety.py`, `test_action_safety.py`, `client.py`, `__init__.py` |
| Documentación | `README.md`, `docs/phase-1a-safety.md`, este informe |

No modificados: `tests/conftest.py` y sus barreras, fixtures de configuración, referencia visual Fase 0, configuración personal, HTML/CSS/temas, manifest, íconos, requirements y scripts Windows.

El cliente auxiliar de regresión aporta precondiciones a las llamadas antiguas de los tests; no reintenta conflictos. Las pruebas nuevas usan `TestClient` sin adaptar para verificar ausencia de header, revisión obsoleta, concurrencia real y todos los endpoints protegidos. La UI conserva la revisión capturada por el borrador, no obtiene automáticamente una revisión nueva al pulsar guardar.

## 5. Resultado completo de pruebas

Ejecución final:

```text
167 passed in 8.22s
0 failed, 0 errors, 0 skipped, 0 xfailed
```

Se mantienen los 106 casos de Fase 0, con expectativas actualizadas únicamente para las correcciones y el contrato de revisiones aprobado. Se agregaron 61 casos. Los cuatro XFAIL primero pasaron con las correcciones (XPASS estricto), y solo entonces se retiraron sus marcas. **No queda ningún fallo esperado.**

| Área | Aprobadas |
|---|---:|
| API DECK | 22 |
| Parser/macros | 8 |
| AFK | 11 |
| Backup previo | 4 |
| Settings | 7 |
| Configuración/importación | 12 |
| Contratos DECK y frontend | 24 |
| OBS con dobles | 10 |
| Barreras de aislamiento | 9 |
| Persistencia y recuperación nuevas | 46 |
| Cancelación y seguridad nuevas | 14 |
| **Total** | **167** |

```powershell
.venv\Scripts\python.exe -B -m pytest -q --tb=short -rx --junitxml "$env:TEMP\nova-deck-phase1a-20261010-results.xml"
```

JUnit local: `%TEMP%\nova-deck-phase1a-20261010-results.xml`. Varias ejecuciones de la suite completa terminaron correctamente. Pruebas exclusivamente en TEMP con fixtures sintéticos; sin puertos reales, teclado/OBS nativos ni cambios a configuraciones privadas. El audit hook y dobles de Fase 0 permanecen activos.

Además: sintaxis JavaScript comprobada sin ejecutarlo ni agregar Node; contratos DOM y referencias de helpers verificados. Las fallas inyectadas abarcan backup, serialización no finita, fsync, reemplazo, commit, rollback, archivo settings inexistente e interrupción de proceso.

## 6. Confirmación de integridad y compatibilidad

- `config/buttons.json` y `settings.json` conservan los SHA-256 registrados antes de esta fase.
- Sus copias privadas de Fase 0 coinciden byte a byte; no se migraron ni sobrescribieron esos archivos.
- El diff personal anterior de buttons sigue siendo 371 líneas añadidas y 258 eliminadas; queda fuera de los commits técnicos.
- Los hashes de HTML, styles, themes, manifest y los cinco scripts Windows siguen iguales a Fase 0; sin cambios en assets ni dependencias.
- DECK, editor, perfiles, macros, holds, íconos, temas, cabina, OBS y backups conservan contratos cubiertos por regresión. El JSON y las cuatro claves localStorage no cambiaron.
- El test visual conserva la referencia Fase 0 para markup/CSS/manifest; JS cambia por protocolo y seguridad, por lo que se comprueban sus invariantes y sintaxis en lugar de fingir identidad byte a byte.

Cambios de interacción necesarios y documentados: pestañas antiguas necesitan recargar para enviar revisión; una edición obsoleta ya no gana; AFK exige parada para cambiar modo; TEST MODE pregunta antes de cancelar acciones compartidas. No hay rediseño gráfico.

## 7. Riesgos y límites pendientes

1. **Un solo proceso/worker por configuración.** Los locks son entre threads del proceso; no hay coordinación entre dos servidores distintos. Los scripts existentes arrancan una instancia normal. No habilitar varios workers.
2. **Editores externos no cooperan con los locks.** Se detectan cambios de contenido/revisión y se bloquea recuperación ante contenido ajeno, pero no hay compare-and-swap de filesystem que impida cualquier carrera con otro programa. No editar JSON manualmente durante operaciones de la app.
3. **Disco/OS pueden impedir completar una recuperación o liberación.** En ese caso se conservan copias/journal y se bloquea salida/escritura; no se promete éxito falso ni protección absoluta frente a daño físico del almacenamiento.
4. **No se deshacen efectos ya aplicados.** Una tecla ya recibida o petición OBS ya enviada no puede revertirse de manera genérica. Cancelación es cooperativa y acotada; un timeout requiere reintento informado.
5. **Revisión global conservadora.** Un cambio de rango AFK puede generar conflicto con un borrador de botón. Es seguro pero menos granular; revisiones por recurso pueden evaluarse posteriormente sin relajar la protección.
6. **Validación real pendiente.** No se ejecutó Star Citizen, OBS real ni navegador móvil/tablet. `obsws-python` continúa ausente del entorno local y se sustituyó por un doble en las pruebas. La instalación/conexión física y visual táctil no se certifican aquí.
7. **Sin autenticación, solo LAN confiable.** Ninguna precondición sustituye autorización. No abrir puertos, usar túneles ni permitir redes públicas. Metadatos de versión/release anteriores siguen pendientes de unificación; no se preparó una publicación.

Settings inválidos se diagnostican y no se reparan sobrescribiéndolos automáticamente. Los escritores que requieren una copia válida pueden negarse a operar hasta que se corrija/restaure el archivo. Opciones de arranque como debug/tema por defecto y rango cargado siguen requiriendo reinicio para aplicar restauraciones según el ciclo de vida existente; no se añadió un sistema de recarga global de preferencias.

## 8. Recomendaciones para Fase 1B — pendiente de aprobación

1. Revisar estas diferencias de seguridad en una prueba manual controlada, primero con ambas configuraciones temporales y simulación forzada; preparar un preview inerte antes de conectar un navegador real.
2. Extraer API/preferencias y controles DECK incrementalmente, con esta suite como gate y sin duplicar ejecutores/locks. Mantener las precondiciones también para futuras configuraciones visuales.
3. Introducir después el shell/selector DECK-MFD con MFD vacío; modos, perfiles y pantallas locales por dispositivo, sin widgets ni telemetría.
4. Ejecutar comparación visual antes/después en celular vertical/horizontal, tablet y desktop. Actualizar contratos gráficos solo tras verificar equivalencia, no recalculando hashes para ocultar diferencias.
5. Mantener cualquier dato operacional compartido separado de navegación, con revisión y procedencia; no implementar estado de conexión en vivo en esta transición.

Fase 1B no se ha iniciado. La siguiente autorización debe indicar su alcance; no se publica ni fusiona Fase 1A sin autorización aparte.
