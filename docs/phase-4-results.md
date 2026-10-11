# Fase 4 — Resultados y cierre

Implementación local en `codex/mfd-widget-engine-phase-4`, creada desde `codex/mfd-persistence-phase-3` / `c7d7e96`. Fases previas y sus ramas preservadas. Sin push, release ni merge. **Detener aquí: Fase 5 no autorizada ni implementada.**

## Validación inicial y protección

- Git inicial: Fase 3 presente; único archivo personal pendiente `config/buttons.json`. Se mantuvo fuera de staging/commit.
- Línea base antes de editar: **323 Python +62 contratos JavaScript aprobados**, cero regresiones.
- Se revisaron modelos, MfdService, API, layouts, backups v2, revisiones/journal y núcleo compartido. No se migraron buttons/settings ni se activaron widgets en configuración personal.
- No se modificó ningún controlador de hotkeys/macros, OBS, AFK, cancelación ni scripts Windows. No se modificaron estilos/temas originales de DECK, iconos ni manifest.

SHA-256 inicial y final idénticos:

| Archivo local protegido | SHA-256 |
| --- | --- |
| config/buttons.json | `2e08e823592fceb3976b8eb7b46ef172eba8f323c2a59ca3dc194881cb439514` |
| config/settings.json | `e1daad4be8230c632f9e3d122a7549041893417cf24f24ed8948c45f8e138bae` |
| config/mfd.json | `b6d6526da520c020f0672cee2f3e4e62dafac6c4ea861cd7291ffa5c5c9b98b6` |
| config/mfd-data.json | `b418a761124e797d7146f2cbdad397a4808a0a713d9804b59ca169f73f20fa76` |
| config/backups/phase0-20261010/buttons.json | mismo hash de buttons arriba |
| config/backups/phase0-20261010/settings.json | mismo hash de settings arriba |
| config/backups/phase0-20261010/manifest.json | `a9dcfb76c4133685bdc8c866f137a306f09374d79da1625e1139db73e12ec853` |

## Implementado

1. WidgetRegistry explícito en backend y frontend, versiones/configuración/mínimos/capacidades/fuente; ninguna carga de código desde JSON.
2. WidgetHost con errores por tarjeta, montaje/desmontaje y eliminación de listeners, generaciones para ignorar respuestas tardías. Sin timers nuevos ni ejecución en navegación.
3. LayoutRenderer para las cinco variantes; mínimos, solapamientos/posiciones faltantes y ancho insuficiente → stack seguro completo, sin modificar archivos ni arrastrar widgets.
4. Action Group con referencias al catálogo del mismo perfil, disabled/missing visibles, único ActionClient/ActionService y feedback envío/simulación, sin telemetría inventada.
5. Checklist manual ordenado, avance, guardado explícito y reset confirmado. Datos separados por instancia/perfil/pantalla.
6. Display manual numérico, límites/precisión, coma decimal, procedencia/fecha y fuentes distinguidas. Sin cero ficticio ni fórmulas.
7. PUT operacional acotado a un registro, If-Match obligatorio, backup previo y atomicidad/rollback existentes. Conflictos conservan borrador; recarga explícita.
8. Demo opcional `tools.preview --widgets`: tres perfiles, dos pantallas, todos los widgets y cinco layouts; JSON TEMP, siempre TEST. `examples/mfd-widgets.json` no se instala sobre config personal.
9. CSS MFD aditivo, controles táctiles y transiciones discretas; DECK preservado.

Detalles, ejemplos y endpoints en [arquitectura](phase-4-architecture.md). Checklist y demo en [pruebas](phase-4-testing.md).

## Correcciones detectadas durante esta fase

- Nuevo CSS necesita revalidación igual que los módulos: añadido al middleware existente, sin cambiar rutas DECK.
- Editor DECK oculto en MFD todavía es una sesión de edición: getter de solo lectura conserva ese estado y fuerza simulación en Action Group, con contrato nuevo de regresión.
- Recargar datos tras cambios de definición no debe legitimar un formulario viejo: respuesta incluye definición y la sesión exige igualdad antes de adoptar revisión; pide RELOAD MFD si cambió.
- Una unidad/tipo/progreso almacenado incompatible no se descarta ni convierte automáticamente; error aislado y escritura rechazada.
- Falta de revisión en cliente MFD falla antes de enviar; no hereda una revisión global más nueva.
- Valores numéricos enormes/no finitos y precisión se rechazan claramente, sin excepción decimal inesperada ni redondeo silencioso.

Se actualizó un contrato histórico de Fase 2 que exigía «sin widgets»: ahora comprueba aviso de no telemetría y contenedor aditivo. Se conservaron sus comprobaciones de recuperación/cache y todas las pruebas anteriores; no se eliminó ningún caso ni marca xfail para ocultar errores.

## Archivos modificados/agregados

Backend:

- `app/mfd/widgets.py` (nuevo): registro/contratos/validación numérica y referencias.
- `app/mfd/runtime.py` (nuevo): snapshot, scope, procedencia y persistencia operacional.
- `app/mfd/models.py`: campos aditivos version/config con aislamiento semántico.
- `app/mfd/api.py`: catálogo/runtime/GET-PUT de datos; misma validación local.
- `app/main.py`: revalidación del nuevo CSS únicamente.

Frontend:

- `frontend/assets/mfd/registry.js`, `host.js`, `layout-renderer.js`, `ui.js`, `data-session.js`, `action-group.js`, `operations-checklist.js`, `manual-data-display.js` (nuevos).
- `frontend/assets/core/mfd-client.js` (nuevo), `core/api.js` (revisión de PUT MFD).
- `frontend/assets/app.js`: composición/inyección, misma instancia de ActionClient y política de prueba.
- `frontend/assets/views/mfd.js`: conecta ciclo de vida/resize al host inyectado; sigue sin API/ejecución directa.
- `frontend/assets/views/deck.js`: getter `editing`, sin modificar visibilidad/comportamiento.
- `frontend/index.html`: solo bloques aditivos MFD y hoja CSS adicional.
- `frontend/assets/mfd-widgets.css` (nuevo), sin tocar estilos/temas DECK.

Demo/pruebas/documentación:

- `examples/mfd-widgets.json` (nuevo).
- `tools/preview.py`: flag opt-in `--widgets` y runner explícito adicional.
- `tests/test_mfd_widgets.py` (nuevo), `tests/widget_contracts.js` (nuevo).
- `tests/frontend_contracts.html`: compone también contratos de widgets.
- `tests/test_dual_mode.py`: actualización de expectativa histórica de placeholder.
- `README.md`, `docs/phase-4-architecture.md`, `docs/phase-4-testing.md`, este informe.

**No incluidos:** cambios personales de `config/buttons.json`, settings/datos/backups reales, widgets editoriales, dependencias nuevas o código de fases futuras.

## Resultado completo de pruebas

| Suite | Resultado |
| --- | --- |
| Python histórico (antes de editar) | 323 aprobadas |
| Python completo final, TEMP, pytest sin cache | **412 aprobadas**, 0 fallos, 0 xfail, 0 omitidas; 19.93 s |
| JS core | 20 aprobados |
| JS shell / Dual Mode | 22 aprobados |
| JS persistencia / vista MFD | 20 aprobados |
| JS widgets | 44 aprobados |
| JS total final | **106 aprobados**, 0 fallos |
| git diff --check | Sin errores de whitespace; avisos LF/CRLF de Windows no son fallos |
| Configuraciones y respaldo Fase 0 | Hashes idénticos, no incluidos en los cambios |

89 casos Python nuevos: registro, demo, contratos inválidos aislados, referencias inexistentes/otro perfil, lecturas sin ejecución, ActionService/test/live con fakes, borrado/disabled/cancelación, valores/rango/precisión/fuente, checklists/reset, scoping, dos dispositivos/threads, conflictos, backups v2, fallos atómicos, datos dañados, Origin/límites, preview, assets y código no ejecutable. Se conserva el harness fail-closed anterior.

44 contratos JS nuevos: factories explícitas, contextos de seguridad, pulsación única, feedback, aislamiento, cleanup 100 ciclos, respuestas tardías/scopes, borradores/revisiones, reload/confirmaciones, cinco fuentes, parsing, renderer/fallback y composición con los clientes compartidos. Además se mantuvieron los 62 contratos históricos.

Los 106 contratos se ejecutaron con dobles DOM/transporte en runtime JS V8, mediante carga inerte de fuentes y composición de imports. **No equivale a haber ejecutado el runner ES nativo en navegador ni a revisión visual.** FastAPI sí sirve y revalida los módulos locales; la suite valida grafo resoluble/acíclico, única inicialización y hashes de DECK.

## Verificaciones no ejecutadas

No se realizó revisión visual en navegador nativo ni capturas por viewport en Fase 4. El acceso automatizado a HTTP local había sido bloqueado por política en la etapa anterior y no se intentó eludirlo. Runner nativo, Android/iOS/tablet, gestos, teclado virtual, cabina/fullscreen físicos, LAN/Firewall, doble clic de scripts y ejecución real dentro de Star Citizen/OBS **pendientes**. No se enviaron teclas ni comandos OBS reales. Ningún preview interactivo queda iniciado por esta entrega.

DECK conserva su **compatibilidad automatizada** (funcional y hashes visuales); no se presenta como certificación física nueva. No se implementó estado de conexión en vivo.

## Riesgos pendientes

1. Revisión global conservadora: un guardado puede invalidar otro borrador incluso de distinto widget/dispositivo. Se conserva y exige recarga explícita; revisar revisiones granulares como proyecto separado, sin saltar If-Match.
2. Datos compartidos sin polling/sincronización en vivo. Se ven al recargar explícitamente; no existe indicador de frescura/telemetría certificada.
3. Borradores de widgets se descartan al desmontar/RELOAD MFD; guardar antes de navegar. El editor DECK mantiene su política previa.
4. Cambio de IDs/pasos/unidades puede dejar datos incompatibles. No se renombra, borra ni convierte automáticamente; requiere reconciliación explícita con backup. Tipos desconocidos config inválida se conservan inertes por aislamiento.
5. Archivos con definiciones de widgets de Fase 4 requieren lector Fase 4; un release anterior con modelo estricto puede rechazar los campos nuevos. Los backups antiguos sí se importan en esta fase y los puntos de retorno anteriores se conservan.
6. Un proceso/worker por configuración; locks no coordinan editores externos. No editar JSON fuera de la app durante una escritura. Backup/journal privados no cifrados pueden incluir password OBS: nunca publicar.
7. No hay retención automática; un guardado crea backup completo. Los checklists no guardan con cada checkbox para evitar excesivas copias. Límites 2 MB/documento y 8 MB/backup v2 se conservan.
8. AFK/acciones ya solicitadas pueden seguir al navegar. MFD no agrega parada global; volver a DECK para controles existentes. TEST local no bloquea otros dispositivos; preview/servidor forzado a prueba sí bloquea su salida.
9. Legibilidad, scroll y clasificación auto requieren checklist físico antes de considerar esta interfaz estable en todos los equipos. Se ofrece selección manual y stack seguro sin ocultar widgets.
10. Solo red local confiable, sin login. Origin/revisiones no son autenticación; no publicar puertos, túneles, DMZ ni usar redes públicas.

## Propuesta Fase 5 — requiere aprobación

1. Primero ejecutar y registrar checklist físico/runner nativo de Fase 4; corregir regresiones visuales antes de construir editor.
2. Editor MFD independiente, con borrador de definiciones/layouts, acceso al catálogo de tipos y selección de acciones del mismo perfil. Preview del editor **siempre inerte**, incluso con TEST desactivado.
3. Formularios por contrato: título/descripción, referencias, pasos/IDs estables, etiqueta/unidad/rango/precisión; crear/duplicar/borrar widgets con validación por tarjeta y resumen antes de guardar.
4. Edición inicial por coordenadas/tamaño y variante explícita; conservar las otras cuatro variantes. Aprobar drag-and-drop como subetapa posterior, con alternativas táctiles/accesibles.
5. Guardado de documento con revisión de inicio de borrador, backup y atomicidad existentes. Rechazar conflicto y ofrecer comparación; ninguna fusión/reintento automático.
6. Diseñar antes de implementar la reconciliación de datos al borrar/renombrar widget/paso/unidad: backup previo, confirmación y transacción coherente de ambos documentos; nunca pérdida silenciosa de progreso.
7. Borradores de editor por dispositivo/pestaña; navegación local independiente. Aprobar aparte revisiones granulares, autosave o sincronización en vivo si se desean.
8. Pruebas TEMP/fakes: editor preview sin salida, conflictos de dos dispositivos, copiar IDs sin colisiones, conservación de layouts/datos, import/export y regresión DECK/MFD completos. No telemetría ni frameworks nuevos.

**Esta es una propuesta, no una autorización para avanzar.**
