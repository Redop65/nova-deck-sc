# Fase 3 — Informe de persistencia MFD

Fecha: 10 de octubre de 2026. Rama: `codex/mfd-persistence-phase-3`, basada en `091fc20` de Fase 2. No publicación, fusión ni release. Alcance exclusivo Fase 3.

## Línea base y protección

Antes de editar: Fase 2 presente, 216 Python +42 contratos JS aprobados. Único cambio pendiente del usuario: `config/buttons.json`; preservado fuera de los cambios de esta fase. Revisados riesgos y checklist de Fase 2. No había archivos MFD previos: se añadió ejemplo de pantallas y un archivo operacional local vacío, sin valores del juego.

Hashes protegidos verificados iguales a la línea base:

```text
buttons.json y copia de Fase 0:
2e08e823592fceb3976b8eb7b46ef172eba8f323c2a59ca3dc194881cb439514
settings.json y copia de Fase 0:
e1daad4be8230c632f9e3d122a7549041893417cf24f24ed8948c45f8e138bae
manifest privado de Fase 0:
a9dcfb76c4133685bdc8c866f137a306f09374d79da1625e1139db73e12ec853
```

No se copiaron configuraciones personales a fixtures; no se alteraron perfiles, macros/pausas, OBS, AFK, preferencias o respaldos del usuario. Los datos MFD nuevos son vacíos. El layout manual nuevo agrega un miembro compatible a preferencias locales, sin cambiar las claves históricas.

## Implementado

- Dos documentos independientes versionados: pantallas/layouts/referencias/visual y registros operacionales con procedencia/unidades/fecha. Validación estricta, esquema futuro rechazado, IDs vinculados a DECK, geometría lógica y dependencias verificadas.
- API MFD de lectura/validación/guardado/revisiones, por perfil y por pantalla; guardado específico de variante sin borrar otros layouts. Sin llamadas a ejecutores.
- Revisión global por bytes + revisión numérica de documento; conflictos 412 y precondición 428; validación, backup privado, reemplazo atómico y recuperación antes de confirmar.
- Journal existente extendido hasta cuatro archivos conservando identidad de Fase 1A; rollback completo, incluida ausencia previa y protección de ediciones externas.
- Backups v2 MFD incluidos, sin contraseña OBS descargable; v1/legacy preservan MFD. Todos los documentos entrantes validados contra perfiles entrantes antes de reemplazar.
- MFD corrupto/ausente no bloquea DECK. Editor DECK respalda bytes MFD dañados en copia privada; exportación descargable rechazada hasta reparar, sin exportación parcial silenciosa.
- Vista MFD lee catálogo del backend, sin fallback a otra nave; maneja carga/vacío/error/reintento. Respuestas tardías invalidadas al salir o cambiar perfil; ningún listener/timer duplicado. Un listener resize enlazado por fábrica, sin polling nuevo.
- Auto/manual de cinco variantes por dispositivo/pestaña; preferencias locales independientes. Aplicación de visual permitido (acento/grilla/densidad) solo sobre contenedor MFD.
- Datos operacionales locales ignorados por Git; plantilla vacía distribuible.

No se implementaron widgets, editor MFD, calculadoras, telemetría, sincronización o conexión en vivo. No cambió ejecución, seguridad de prueba/AFK/cancelación ni scripts Windows.

## Archivos de la fase

Backend: `app/mfd/__init__.py`, `models.py`, `service.py`, `api.py`; `app/persistence.py`, `app/backup.py`, `app/main.py`.

Frontend: `frontend/index.html` (solo bloque aditivo MFD), `assets/app.js` (inyección de lector), `assets/core/navigation.js`, `assets/core/mfd-layout.js`, `assets/views/mfd.js`, `assets/dual-mode.css`. CSS/temas/manifest y HTML DECK conservados por hash de Fase 0.

Configuración nueva: `config/mfd.json`, `config/mfd-data.example.json`, archivo local vacío `config/mfd-data.json` excluido de Git, `.gitignore`.

Pruebas: `tests/test_mfd_persistence.py`, `tests/mfd_contracts.js`, `tests/fixtures/mfd*.json`; ajustes de `tests/conftest.py`, `test_backup.py`, `dual_mode_contracts.js`, `frontend_contracts.html`, `tools/preview.py` para v2, catálogos asíncronos y rutas/temp fixtures. Se conservaron todos los casos previos; la expectativa de versión de exportación se actualizó y v1 se prueba explícitamente.

Documentación: README y tres documentos Fase 3. Informes anteriores conservados como históricos.

## Resultado automatizado

| Verificación | Resultado |
| --- | --- |
| Suite Python completa, configuración TEMP y salidas bloqueadas | **323 aprobadas**, 0 fallos, 0 XFAIL |
| Contratos JavaScript core | **20 aprobados** |
| Contratos Dual Mode anteriores, catálogo doble asíncrono | **22 aprobados** |
| Contratos nuevos de catálogo/layout MFD | **20 aprobados** |
| Runner nativo de módulos ES servido por preview FastAPI | **62 PASSED / 0 FAILED** |
| Preservación de diseño DECK (hashes CSS/temas/manifest/HTML) | Aprobada dentro de suite |
| Archivos personales y copias Fase 0 | Hashes intactos |

Pruebas nuevas cubren creación/lectura/versiones, errores estructurales y datos inválidos, todas las variantes independientes, perfiles vacíos/huérfanos, revision/ETag/cambios externos, dos guardados concurrentes, cuatro documentos en rollback/importación interrumpida, falla de recuperación sin sobrescritura externa, restauración reparadora, manifest de versiones, backups nuevos/antiguos, origen/tamaño, rutas privadas no servidas, rechazo de profundidad JSON, ausencia original, AFK simulado sin cambios al guardar y ninguna acción por navegar/validar.

JavaScript agrega clasificación responsive pura, preferencia manual por dispositivo/pestaña, catálogo servido/ausente/dañado, respuesta de perfil equivocada, respuestas tardías tras unmount/cambio de perfil, reintento, resize sin red/escritura, 100 montajes sin listeners nuevos y selección de pantalla restaurada. Mantiene los 200 ciclos del contrato Dual Mode.

Durante desarrollo se corrigieron dos problemas de pruebas: ID autogenerado gigante por cuerpo de 2 MB parametrizado (se asignaron IDs cortos); mensaje esperado demasiado específico para profundidad JSON (el límite del decodificador depende del runtime; se comprueba rechazo 422 con detalle). No son fallos esperados pendientes ni regresiones DECK. También se endurecieron versión/manifest, revisión máxima y errores del decodificador.

## Interacción de navegador y límites

En preview con cuatro fixtures TEMP se ejecutó el runner ES nativo (62/0), se observó MFD Vulture vacío sin herencia y se seleccionó Default/Operations y Overview, cargados desde backend con descripción y grilla lógica. No se ejecutaron teclado/OBS reales.

Al continuar, el acceso automatizado al navegador fue bloqueado por su política; no se intentó eludirlo. **No se completó la revisión visual responsive por tamaños de Fase 3 ni una captura final.** Las clasificaciones por tamaños sí están probadas con funciones puras, pero no equivalen a render/gestos en hardware real. Android/iOS/tablets, LAN/Firewall, fullscreen, suspensión, scripts con doble clic y compatibilidad dentro de Star Citizen/OBS quedan pendientes. El [checklist manual](phase-3-testing.md) separa estos casos.

## Riesgos pendientes

1. Un proceso/worker por configuración; locks internos no coordinan editores externos. Revisión detecta cambios entre lecturas, pero un editor externo durante reemplazo no sigue el protocolo. Journal bloquea recuperación si detecta edición externa.
2. Revisión global conservadora: una nota MFD puede invalidar borrador DECK. No hay fusión automática; comparar y recargar. Un futuro historial granular requiere diseño propio, no omitir If-Match.
3. Importación antigua que cambia IDs DECK conserva MFD byte por byte, pudiendo dejar referencias huérfanas. Se anuncian como inválidas; reparar explícitamente. No se renombra ni elimina MFD en silencio.
4. Copias privadas/journales pueden incluir password OBS y datos operacionales; no están cifrados ni servidos. No subir a GitHub. `mfd.json` sigue versionado como ejemplo: revisar cambios personales antes de publicar.
5. Backup v2 tiene límite agregado de 8 MB, iguales para export/import; v1/legacy mantienen 2 MB. Documentos MFD máximo 2 MB, incluida normalización/revisión. Para conjuntos mayores, reducir/particionar antes; no se implementó compactación, archivo histórico ni retención automática de copias.
6. Procedencia es una etiqueta declarada por el cliente, no prueba de autenticidad. No hay adquisición/validación de telemetría ni motor de cálculo.
7. Layouts son coordenadas y referencias reservadas; todavía no hay render de widgets, detección de superposiciones entre widgets distintos ni editor. Clasificación automática puede requerir corrección manual en equipos/zoom particulares.
8. Cambiar IP/puerto/origen o borrar almacenamiento pierde preferencias; estas no son parte del backup del servidor. Vieja dependencia de localStorage DECK se conserva.
9. AFK real continúa al navegar por diseño. MFD no ofrece un control nuevo de parada; volver a DECK para los controles existentes. No hay conexión en vivo ni reconexión nueva.
10. Red local confiable, sin login. Origen validado en rutas MFD no sustituye autenticación/firewall ni cubre herramientas locales sin Origin. No exponer a Internet, redes públicas, túneles o DMZ.

## Propuesta Fase 4 — pendiente de aprobación

1. Definir registro pequeño de widgets con descriptor/versión/validación y ciclo mount/update/unmount/dispose; límites y aislamiento por widget; tipos desconocidos visibles pero inertes.
2. Primeros widgets: checklist **manual** y panel de controles que referencie perfil/ID DECK. Reutilizar el único ActionService y política de prueba/cancelación; no teclas/macros arbitrarias desde vistas.
3. Renderizar layouts lógicos por variante y mostrar siempre fuente, disponibilidad/unidades/fecha. Resolver superposiciones y fallback con aprobación explícita; no inventar estados de nave.
4. Persistencia operacional con revisiones/conflictos y backups existente. Sin polling/telemetría de juego; aprobar aparte sincronización o conexión en vivo.
5. Nuevas pruebas inertes: widget defectuoso sin afectar vecinos/DECK, desmontaje sin timers/listeners, referencias inválidas, prueba obligatoria sin salida, conservación de cinco layouts y datos, roundtrip backups/concurrencia.
6. Completar validación física Fase 2/3 antes de considerar estable la nueva interacción. Editor drag-and-drop sigue como etapa separada, sin React/Node.

**Detenerse aquí: Fase 4 no implementada ni autorizada.**
