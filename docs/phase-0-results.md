# Fase 0 — Informe de resultados

Fecha: 10 de octubre de 2026. Rama: `codex/dual-mode-phase-0`. Base: `1153abe` más la personalización local previa de `config/buttons.json`.

## Resultado ejecutivo

Fase 0 completada como preparación: respaldo local verificado, suite aislada ejecutable, contratos DECK documentados y plan de Fase 1 preparado. **No se implementó MFD ni se alteró comportamiento o diseño de la app.**

Resultado de la ejecución final:

```text
102 passed, 4 xfailed in 2.66s
```

106 casos ejecutados, cero fallos inesperados y cero errores. Los cuatro XFAIL reproducen dos defectos existentes, no resueltos en esta fase. El XML JUnit los representa como cuatro `skipped` de tipo `pytest.xfail`; no significa que los casos no se ejecutaran.

Comando usado desde PowerShell:

```powershell
.venv\Scripts\python.exe -B -m pytest -q --tb=short -rx --junitxml "$env:TEMP\nova-deck-phase0-20261010-results.xml"
```

Informe XML local: `%TEMP%\nova-deck-phase0-20261010-results.xml`. Es temporal y no se publica. Esta página conserva el resumen reproducible en el repositorio.

## Casos por área

| Archivo | Casos aprobados | Fallos esperados |
|---|---:|---:|
| `test_api.py` | 22 | 0 |
| `test_keyboard.py` | 8 | 0 |
| `test_afk.py` | 11 | 0 |
| `test_backup.py` | 4 | 0 |
| `test_settings.py` | 4 | 3 |
| `test_configuration_contracts.py` | 12 | 0 |
| `test_deck_contracts.py` | 22 | 1 |
| `test_obs_contracts.py` | 10 | 0 |
| `test_isolation.py` | 9 | 0 |
| **Total** | **102** | **4** |

Se conservaron y adaptaron los 43 casos preexistentes a fixtures/directorios temporales, y se añadieron 63 casos de regresión, aislamiento y caracterización. Las pruebas de dispatch utilizan dobles: ningún caso pulsa teclas sobre el PC, realiza grabaciones, cambia escenas OBS o conecta al juego.

## Integridad comprobada al terminar

- Los **20 hashes de archivos protegidos coinciden** con el manifiesto inicial: dos configs, ocho módulos backend, cinco archivos frontend y cinco scripts Windows.
- Las copias locales de `buttons.json` y `settings.json` coinciden byte a byte con sus originales.
- Configuración y respaldo privado siguen ignorados por Git. Los endpoints de archivos privados devolvieron 404 en tests.
- No hay diff en `app/`, `frontend/`, `assets/` ni scripts Windows.
- El diff de `buttons.json` sigue siendo exactamente la personalización previa: 371 líneas añadidas y 258 eliminadas. No pertenece a los cambios implementados aquí.
- `git diff --check` no detectó problemas de whitespace. No se hizo stage, commit, push ni release.

## Problemas detectados y correcciones necesarias

### BASE-01 — Colisión de backups y temporal compartido (prioridad alta)

**Evidencia:** en el primer test de dos POST concurrentes desde clientes diferentes, una petición terminó en `FileNotFoundError` al reemplazar un backup `.json.tmp`. `BackupManager._save_local_backup()` usa solo timestamp como nombre, y `_atomic_json_write()` usa un `.tmp` fijo por destino. Dos marcas de tiempo iguales pueden sobrescribir la misma copia o disputarse el mismo temporal.

**Regresión determinista:** `test_local_backups_have_distinct_names_when_clock_timestamps_coincide` congela el reloj y pide dos copias; reciben el mismo nombre. XFAIL estricto, limitado a fallo de aserción. Así no dependemos de repetir una carrera intermitente.

**Corrección propuesta:** nombres únicos, temporales únicos y coordinación transaccional entre backup y mutación. También cubrir importación y ajustes AFK; el lock del catálogo no protege esa secuencia completa. No aplicada por estar fuera del alcance protector de Fase 0.

### BASE-02 — No existe detección de edición obsoleta (prioridad alta para Dual Mode)

**Evidencia:** dos clientes leen el mismo botón y guardan sucesivamente distintas ediciones. Ambos reciben 200 y la segunda prevalece. `test_current_editor_uses_last_write_without_conflict_detection` conserva esa caracterización, sin fingir que existe protección de conflictos.

**Corrección propuesta:** revisión/ETag, precondición en todas las escrituras y comparación bajo lock coordinado; error de conflicto que conserve el borrador. Debe tratarse explícitamente la compatibilidad de clientes cacheados. Pendiente de autorización.

### BASE-03 — TEST MODE local no transforma un AFK real ya iniciado (prioridad alta para política de simulación)

**Evidencia:** `AfkController.start()` captura el modo del primer inicio; si ya está activo, otro `start(test_mode=True)` devuelve el ciclo existente. La prueba usa callback inerte. Activar la preferencia TEST MODE en otro navegador no garantiza que detenga o convierta un ciclo compartido.

**Protección verificada hoy:** un servidor construido con `force_test_mode=True` no permite que payloads `test_mode=False` ejecuten hotkeys, macros, OBS ni inicien AFK real. La suite añade bloqueo de salida y red incluso en casos de dispatch.

**Decisión pendiente:** definir parada/reinicio explícitos o rechazo informado cuando un cliente solicita simulación y el ciclo existente es real. No modificar silenciosamente AFK como efecto de cambiar pantalla/perfil. No aplicado en Fase 0.

### BASE-04 — Settings con estructura incorrecta puede abortar el arranque (prioridad media/alta)

**Evidencia:** `load_app_settings()` presupone objetos raíz y `app`; entradas `[]`, `{"app": null}` y `{"app": []}` generan `AttributeError`, no el fallback previsto para JSON inválido. Tres XFAIL estrictos limitados a esta excepción.

**Corrección propuesta:** validar tipos estructurales antes de `.get`, diagnóstico claro y fallback consistente, sin sobrescribir settings ni exponer password. No aplicada en Fase 0.

### Observaciones de compatibilidad, sin cambio funcional

- IDs mutables y movimientos entre perfiles requieren tratamiento de referencias MFD futuras. Los IDs de botón no son globalmente únicos.
- Guardar sin `position` mueve al final de la página; el frontend actual envía posición al editar. Se documentó, no se cambió.
- `app/main.py` declara versión `1.2.1`, mientras el último tag **local** encontrado es `v1.2.6` y el cache key del frontend usa `1.2.7-afk-range`. Unificar metadatos al preparar una versión futura; no se investigó ni modificó GitHub en esta fase.
- El servidor interactivo `--test-mode` simula acciones, pero no convierte el editor/importación en un entorno de archivos aislado. Las pruebas automatizadas sí son independientes de la configuración real.

## Entorno y límites de verificación

Windows, Python 3.12.10; entorno existente: FastAPI 0.115.14, Starlette 0.46.2, Pydantic 2.13.4, Uvicorn 0.34.3, pytest 8.4.1, httpx 0.28.1 y pynput 1.8.1.

`obsws-python` no está instalado en este entorno local aunque figura en `requirements.txt`. No se alteraron dependencias para esta fase: los tests usan un módulo/cliente inerte, por lo que verifican dispatch y errores, **no** conexión real a OBS ni la instalación de su paquete. Una validación real del entorno requiere instalar las dependencias declaradas cuando se autorice y se necesite usar OBS.

No se ejecutó Star Citizen, inyección Windows, OBS real, navegador móvil/tablet ni medición de rendimiento visual. La conservación visual se verificó por hashes, contratos DOM y ausencia de cambios, no mediante nuevas capturas en dispositivos. El checklist manual está preparado en `phase-0-testing.md`.

## Confirmación de DECK y siguiente paso

DECK mantiene su código, configuración local, estilo y comportamiento previo: archivos protegidos sin cambios y contratos existentes aprobados en aislamiento. Esto **no** corrige los defectos anteriores ni garantiza todavía escrituras multi-dispositivo seguras.

Recomendación: revisar y aprobar la Fase 1 en dos partes, estabilización de persistencia/simulación (1A) y shell Dual Mode con extracción incremental (1B). Ver `phase-1-plan.md`. Se detiene aquí; no hay autorización implícita para comenzar esa fase.
