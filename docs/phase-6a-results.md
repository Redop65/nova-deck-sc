# Fase 6A — Resultados Ship Operations / Reclaimer

Fecha: 11 de octubre de 2026. Base local Fase 5 `a580e55`; rama nueva `codex/ship-operations-reclaimer-phase-6a`. No publicado/fusionado en GitHub. Fase 6B no implementada.

La validación física móvil previa no estaba completada. El usuario autorizó continuar con demo/pruebas aisladas y esa validación pendiente antes de los cambios funcionales.

## Entrega

Plantilla opt-in mediante MFD → DESIGN MFD → SHIP TEMPLATES, con preview, destino, origen explícito para nuevo perfil Reclaimer, selección de referencias DECK válidas, confirmación y cancelación. Agrega Bridge, Salvage y Cargo sin sobrescribir pantallas; repetición usa IDs con sufijos. Cinco layouts por pantalla, procedimientos con IDs estables, SCU y notas/materiales manuales con procedencia/fecha.

Reutiliza Designer, WidgetHost, Action Group, Operations Checklist, Manual Data Display, ActionService y persistencia/backup existentes. Versión 2 de Manual Data Display permite texto explícito, sin migrar la versión 1 numérica ni los documentos. No hay acciones al navegar, inventario, telemetría, sesiones compartidas ni estado de conexión en vivo.

Guía de uso: [README](../README.md#ship-operations--reclaimer--fase-6a). Contratos e invariantes: [arquitectura](phase-6a-architecture.md). Procedimiento seguro y hardware pendiente: [pruebas](phase-6a-testing.md). Próxima etapa solo como [propuesta](phase-6b-proposal.md).

## Resultados automatizados

Antes de implementar: **465 Python aprobados en 39.55 s**, **155 contratos JavaScript aprobados**, sin regresiones.

| Suite final | Resultado |
| --- | --- |
| Python completo, archivos TEMP y barreras de seguridad | **511 passed in 78.25s**, exit 0 |
| Contratos JS históricos | 155 aprobados, todos conservados |
| Contratos JS Ship Operations | 26 aprobados |
| JS completo, módulos ES servidos por FastAPI en navegador | **181 PASSED / 0 FAILED**, sin errores de consola |

Sin pruebas omitidas, xfail ni fallos inesperados en estas ejecuciones. +46 casos Python y +26 contratos JS. El tiempo de ejecución no es un benchmark: hubo comprobaciones de navegador concurrentes.

Cobertura: opt-in/no escrituras al cancelar/preview, conservación de perfiles/pantallas/settings/registros, clonación de controles por ámbito, tres pantallas/cinco geometrías, pasos estables y progreso independiente, texto literal/XSS, SCU/contenedores, procedencia/fecha, restauración completa, formato explícito/archivado confirmado, creación repetida, límites/IDs/JSON/origen/headers, conflictos simultáneos y dato modificado entre preview/commit, backup fallido y rollback de segunda escritura. Preview simula hotkeys/macros/OBS y datos solo en memoria; 100 ciclos de suspensión/resume liberan listeners/hosts sin recarga ni ejecución.

Las pruebas Python usan harness TEMP que impide acceder a config personal o ejecutar teclado/OBS/red. El runner JS utiliza dobles y no importa app.js. La comprobación visual sí abre app.js, pero sobre `tools.preview --widgets --port 18766`, loopback, fixtures TEMP, TEST forzado y barreras nativas. No se utilizó Star Citizen ni OBS real.

## Comprobaciones nativas realizadas

- Incorporación en la demo: UI confirmó PLANTILLA INCORPORADA con nombre de backup previo; diseñador del perfil Reclaimer mostró las tres pantallas.
- Navegación explícita Reclaimer → Bridge, Salvage y Cargo; controles DECK en TEST, procedimientos y campos manuales visibles.
- Observación de preview marcada SIMULADO, no copiada como dato operacional. Nuevo registro de referencia de operación guardado en TEMP mostró MANUAL, fecha ISO/provenance; no se utilizó como telemetría.
- Apertura posterior de SHIP TEMPLATES, preview local y cancelación sin segunda incorporación. Catálogo no ofrece recrear Reclaimer existente.
- Revisión de cinco tamaños por DOM sobre Salvage; todos los widgets sin desborde horizontal interno observado. Controles/teclado virtual físicos no verificados.
- Un intento de control de una pestaña secundaria no respondió; se recuperó usando la pestaña de demo activa. No se atribuye a aprobación de flujo ni a validación de hardware. Los resultados anteriores se apoyan en estados visibles efectivamente obtenidos.

| Viewport solicitado y medido | Ancho cliente/documento | Layout observado |
| --- | --- | --- |
| 390×844 | 375 / 375 | phone-portrait |
| 844×390 | 844 / 844 | phone-landscape |
| 768×1024 | 753 / 753 | tablet-portrait |
| 1024×768 | 1009 / 1009 | tablet-landscape |
| 1280×900 | 1265 / 1265 | desktop |

Scroll de canvas/preview interno y stack seguro siguen deliberados para mantener legibilidad. La matriz se midió en navegador de escritorio; no prueba Safari/Chrome móvil, tacto, orientación física, cabina con barras móviles, teclado virtual o dos equipos LAN. Esas pruebas siguen pendientes con autorización del usuario.

## Problemas encontrados y corregidos durante la implementación

1. `textarea.type` es de solo lectura en navegador real: el nuevo campo de texto ya no lo asigna. El doble DOM modela esa restricción y el contrato de preview vuelve a probar su montaje/guardado.
2. Una variable local de preview ocultaba la función homónima: renombrada para evitar error de inicialización.
3. Cerrar el diseñador tras crear perfil no refrescaba el selector MFD: ahora refresca catálogo sin adoptar navegación del diseñador. Regresión añadida que verifica perfil/pantalla previa conservados, sin cargas al estar oculto.

## Configuraciones personales protegidas

Cambios personales iniciales sin confirmar: `config/buttons.json` **y `config/mfd.json`**, ambos preservados y excluidos del commit. La segunda modificación ya existía al comenzar Fase 6A; se tomó como nueva línea base, sin restaurarla al estado de Fase 5.

Hashes SHA-256 actuales iguales a los del inicio de Fase 6A:

| Archivo | SHA-256 |
| --- | --- |
| buttons.json | `2E08E823592FCEB3976B8EB7B46EF172EBA8F323C2A59CA3DC194881CB439514` |
| settings.json | `E1DAAD4BE8230C632F9E3D122A7549041893417CF24F24ED8948C45F8E138BAE` |
| mfd.json | `653309B6253C58867D3C83359BC6A22E9BBDC2A3E459C9B94583A02D99D9743C` |
| mfd-data.json | `B418A761124E797D7146F2CBDAD397A4808A0A713D9804B59CA169F73F20FA76` |

Backups Fase 0 intactos: buttons/settings mantienen los hashes de arriba; manifest `A9DCFB76C4133685BDC8C866F137A306F09374D79DA1625E1139DB73E12EC853`. Ningún backup personal ni credencial está incluido en esta entrega. La demo no leyó/copió ni modificó esos documentos.

## Archivos de entrega

- Backend: `app/mfd/api.py`, `app/mfd/widgets.py`, `app/mfd/templates/__init__.py`, `reclaimer.py`, `service.py`.
- Frontend: `frontend/assets/core/template-client.js`, `mfd/template-picker.js`, `mfd/designer.js`, `mfd/designer-draft.js`, `mfd/registry.js`, `mfd/manual-data-display.js`, `views/mfd.js`, `app.js`, `mfd-designer.css`, `frontend/index.html`.
- Pruebas/demo: `tests/test_ship_operations.py`, `tests/ship_contracts.js`, `tests/frontend_contracts.html`, `tools/preview.py`.
- Documentación: README, arquitectura/resultados/checklist Fase 6A, propuesta Fase 6B y capturas sintéticas siguientes.

No se modifica diseño/CSS original DECK, temas, motor de acciones, controladores teclado/OBS, AFK ni scripts Windows. Regresión histórica completa aprobada; esto confirma compatibilidad automatizada, no funcionamiento físico del juego ni todos los equipos móviles.

## Capturas de la demo aislada

![Opt-in, destino y controles](screenshots/phase-6a-opt-in.jpg)

![Overview / Bridge](screenshots/phase-6a-bridge.jpg)

![Salvage Operations](screenshots/phase-6a-salvage.jpg)

![Cargo Management](screenshots/phase-6a-cargo.jpg)

![Salvage a 390×844, no dispositivo físico](screenshots/phase-6a-salvage-phone.jpg)

## Riesgos y límites pendientes

- Hardware móvil pendiente; no declarar aprobación de usabilidad física hasta el checklist.
- SCU/notas independientes, no inventario ni sesión; ningún total se sincroniza automáticamente entre pantallas.
- Revisión global conservadora: guardar otro dato puede causar 412. Recargar/revisar explícitamente; no fusión ni autosave.
- Crear perfil copia todas las páginas/botones del origen elegido; la selección de controles solo decide qué referencias se muestran en Bridge. Comprobar bindings reales antes de uso live. No se modifican asignaciones del juego.
- Texto v2 explícito no compatible con renderer antiguo; backup previo para downgrade. Emojis pueden consumir dos unidades del límite frontend conservador.
- Restauración completa, no selectiva; backups/archives consumen espacio y pueden incluir información privada. Una instancia/worker por configuración, solo LAN confiable.
- AFK/acciones del PC compartidos siguen activos bajo las políticas anteriores al navegar; preview no cancela procesos existentes.

Se detiene el trabajo aquí. Fase 6B requiere revisar resultados, completar validación física y aprobar su alcance.
