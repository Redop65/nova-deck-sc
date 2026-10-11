# Fase 5 — Resultados de MFD Visual Designer

Fecha: 11 de octubre de 2026. Base local: Fase 4 `543984e`. Rama nueva: `codex/mfd-visual-designer-phase-5`. No se publicó ni fusionó en GitHub. Fase 6 no implementada.

## Entrega

Acceso: reiniciar el servidor tras actualizar el código → MFD → **DESIGN MFD**. El diseñador tiene su propio borrador de perfil, separado del editor DECK. Permite crear/renombrar/duplicar/eliminar/reordenar pantallas, elegir la inicial, y crear/editar/duplicar/eliminar widgets. Incluye biblioteca, propiedades, referencias DECK con búsqueda, pasos de checklist con IDs estables, unidades/precisión/límites manuales y opciones visuales declarativas.

Cinco variantes independientes, grilla visible, snap, mínimos, detección de solapamiento, mouse con asas/guías y controles táctiles explícitos. La ubicación segura se solicita por variante. Preview reutiliza WidgetHost/LayoutRenderer con servicios solo en memoria: ninguna interacción del diseñador o su preview despacha hotkeys, macros, OBS ni escrituras de datos operacionales.

Guardar usa la revisión original, validación previa, confirmación de efectos, backup privado y transacción recuperable. Los datos afectados se archivan con su definición anterior; duplicar no copia valores/progreso. Un conflicto conserva el borrador. REVISAR ACTUAL muestra el servidor sin adoptar su revisión; RECUPERAR GUARDADO requiere descarte explícito.

Arquitectura detallada: [phase-5-architecture.md](phase-5-architecture.md). Uso y recuperación: [README](../README.md#mfd-visual-designer--fase-5). Procedimiento reproducible: [phase-5-testing.md](phase-5-testing.md).

## Línea base y resultados automatizados

Antes de modificar: **412 pruebas Python +106 contratos JS aprobados**, sin regresiones. Se preservó la rama Fase 4 y se creó la rama Fase 5 desde su commit.

Después:

| Suite | Resultado final | Incremento |
| --- | --- | --- |
| Python, suite completa aislada | **465 passed in 41.55s** | +53 casos del diseñador |
| JS core | 20 aprobados | Histórico |
| JS Dual Mode | 22 aprobados | Histórico |
| JS persistencia/vista MFD | 20 aprobados | Histórico |
| JS widgets | 44 aprobados | Histórico |
| JS diseñador | 49 aprobados | Nuevos |
| JS total, módulos ES nativos en navegador | **155 PASSED / 0 FAILED** | +49 |

Sin fallos inesperados, marcas de fallo esperado ni pruebas omitidas en estas ejecuciones. Los 412 casos Python y 106 contratos JS históricos se mantienen en la suite. La última ejecución Python terminó con código 0. El runner JS final no registró errores de consola.

Pruebas Python: archivos TEMP y barreras del harness contra configuración personal, red saliente y ejecución nativa. JS: funciones puras, DOM doble y servicios inertes; runner sin app.js ni llamadas API reales. La comprobación visual de la app utilizó un único proceso `tools.preview --widgets --port 18766`, loopback, fixtures TEMP y TEST forzado, distinto del servidor personal. No se utilizó Star Citizen, teclado real ni OBS real.

Cobertura nueva: CRUD e IDs, cinco geometrías independientes, mínimos/colisiones, borrador y descarte, selección inicial implícita/expresa, preview sin transporte, listeners/100 ciclos, referencias rotas, progreso conservado, duplicación sin datos, archivado confirmado, export/import y restauración completa, presupuesto de archivos, fallos de backup/segunda escritura y rollback, revisiones concurrentes y cambio de datos entre preflight/PUT, protección de origen/tamaño/JSON, rutas y MIME de módulos.

## Comprobaciones visuales realizadas

Todas sobre preview aislado. No equivalen a pruebas de hardware móvil.

| Verificación | Evidencia / alcance |
| --- | --- |
| App servida por FastAPI, imports ES y acceso MFD → diseñador | UI cargada, biblioteca y propiedades visibles; runner nativo final 155/0 |
| Crear pantalla y Manual Data Display | Nombre, descripción, unidad %, precisión 1 y límites 0–100; guardado confirmado con backup y recarga desde otro cliente |
| Mouse | Movimiento con snap y redimensionamiento por asas verificados; rechazo/cancelación también cubiertos por contratos finales |
| Touch UI | Flechas, dimensiones y ± accesibles en viewport de teléfono; no se usó pantalla táctil física |
| Preview | Tablet con Action Group/Checklist/Manual Display, mensajes SIMULADO y sin afirmar telemetría |
| Dos clientes del navegador | A guardó `Bridge / Guardado A`; B recibió conflicto, mantuvo `Bridge / Borrador B` y revisó JSON actual sin sustituirlo |
| Recuperar/discard/destrucción/restauración | Cubiertos automáticamente; no se certifica una ejecución manual completa de todos estos flujos |

Matriz de anchos medida sobre el DOM, no inferida solo por el tamaño solicitado:

| Viewport | Ancho de documento | Resultado |
| --- | --- | --- |
| 390×844 | 375 | Sin desborde horizontal de página |
| 844×390 | 844 | Sin desborde horizontal de página |
| 768×1024 | 753 | Sin desborde horizontal de página |
| 1024×768 | 1009 | Sin desborde horizontal de página |
| 1280×900 | 1265 | Sin desborde horizontal de página |

El canvas/preview tienen scroll interno deliberado para preservar el tamaño legible. También se revisó la disposición de escritorio amplio. Los gestos físicos, teclado virtual, LAN y Safari/Chrome móviles quedan pendientes en el checklist.

## Configuración personal protegida

El único cambio personal inicial sin confirmar era `config/buttons.json`; permaneció fuera del commit. No se migró ni sobrescribió ninguno de los cuatro documentos reales. Los hashes SHA-256 se compararon con la línea base:

| Archivo | SHA-256 sin cambios |
| --- | --- |
| `config/buttons.json` | `2e08e823592fceb3976b8eb7b46ef172eba8f323c2a59ca3dc194881cb439514` |
| `config/settings.json` | `e1daad4be8230c632f9e3d122a7549041893417cf24f24ed8948c45f8e138bae` |
| `config/mfd.json` | `b6d6526da520c020f0672cee2f3e4e62dafac6c4ea861cd7291ffa5c5c9b98b6` |
| `config/mfd-data.json` | `b418a761124e797d7146f2cbdad397a4808a0a713d9804b59ca169f73f20fa76` |
| `config/backups/phase0-20261010/buttons.json` | Igual a buttons.json anterior |
| `config/backups/phase0-20261010/settings.json` | Igual a settings.json anterior |
| `config/backups/phase0-20261010/manifest.json` | `a9dcfb76c4133685bdc8c866f137a306f09374d79da1625e1139db73e12ec853` |

DECK conserva sus estilos/temas/markup histórico y las pruebas de acciones, editor, perfiles, macros, OBS, AFK, cabina, backups y scripts Windows. ActionService y los scripts Windows no se modificaron. Esto confirma compatibilidad automatizada; no certifica hotkeys/OBS en juego ni una instalación física Windows nueva.

## Archivos de implementación

- Backend: `app/mfd/designer.py` nuevo; `api.py`, `models.py`, `widgets.py` extendidos dentro de MFD.
- Frontend nuevo: `core/designer-client.js`, `mfd/designer-draft.js`, `mfd/designer.js`, `mfd/local-preview.js`, `mfd-designer.css`.
- Integración mínima: `app.js`, `views/mfd.js`, `mfd/host.js`, `mfd/manual-data-display.js`, bloques MFD de `index.html`. Sin reemplazar CSS DECK.
- Pruebas/preview: `test_mfd_designer.py`, `designer_contracts.js`, runner `frontend_contracts.html`, allowlist de `tools/preview.py`.
- Documentación: README, arquitectura/resultados/checklist Fase 5 y propuesta Fase 6; capturas originales JPEG de fixtures, sin assets oficiales ni configuraciones privadas.

## Riesgos y límites pendientes

1. Borrador en memoria: permanece al navegar DECK/MFD, pero recargar/cerrar navegador lo pierde. No hay autosave ni fusión automática.
2. Revisión global conservadora: cambios ajenos incluso en otro documento invalidan el guardado. Se rechaza antes de sobrescribir; revisar y recuperar explícitamente.
3. Archivos protectores: máximo 1000 registros históricos/2 MB, con presupuesto preventivo conservador. Si excede se rechaza sin cambios; no hay purga ni restauración selectiva. Recuperación mediante importación de backup completo, que restaura toda la configuración.
4. Compatibilidad hacia atrás de lectura, no downgrade automático: los JSON anteriores siguen funcionando. Un lector estricto anterior puede rechazar campos nuevos después del primer guardado Fase 5; conservar originales anteriores, no confiar en backups normalizados nuevos para downgrade.
5. Edición/preview no disparan comandos, pero no cancelan acciones o AFK previamente iniciados. Para detener el PC usar las políticas de seguridad existentes de DECK; no se alteraron.
6. Sin telemetría, radar, calculadoras avanzadas, conexión en vivo, plugins JS ni nuevos frameworks. No se inicia Fase 6.
7. Pendiente: Android/iOS físicos, dos dispositivos LAN, teclado virtual, fullscreen, scroll táctil prolongado, rendimiento de configuraciones máximas e instalación/scripts/Firewall. Ver checklist antes de publicar.

## Capturas

Capturadas en el navegador de prueba, con configuración sintética TEMP. No son datos de la nave ni pruebas físicas.

![Editor final con biblioteca, grilla y propiedades](screenshots/phase-5-final-editor.jpg)

![Escritorio amplio](screenshots/phase-5-desktop.jpg)

![Teléfono vertical](screenshots/phase-5-phone.jpg)

![Controles táctiles](screenshots/phase-5-touch.jpg)

![Preview de tablet](screenshots/phase-5-preview-tablet.jpg)

![Teléfono horizontal](screenshots/phase-5-phone-landscape.jpg)

![Guardado con backup previo](screenshots/phase-5-saved.jpg)

![Borrador conservado y comparación del servidor](screenshots/phase-5-conflict.jpg)

## Próxima fase — solo propuesta

[Fase 6: Ship Operations](phase-6-proposal.md): procedimientos opt-in por nave, datos manuales con procedencia, sesiones operacionales y recuperación selectiva, con contratos/migración explícita si hacen falta. Requiere aprobación independiente; no se implementó.
