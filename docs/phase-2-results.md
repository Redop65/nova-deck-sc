# Fase 2 — Dual Mode Interface

Fecha: 10 de octubre de 2026. Rama local: `codex/dual-mode-phase-2`, creada desde `codex/shared-core-phase-1b`, commit `0dd1877`. Alcance exclusivo: 2A, 2B y 2C. Sin publicación, merge, widgets, editor MFD ni persistencia de layouts.

## 1. Protección de la línea base y validación 2A

Antes de las nuevas vistas, Git solo mostraba la personalización anterior de `config/buttons.json` (371 líneas añadidas, 258 eliminadas). No se hicieron stash, reset, checkout de archivos ni migraciones. Las ramas de Fases 0, 1A y 1B permanecen intactas.

La suite original dio **199 Python aprobadas, sin fallos ni XFAIL**, y **20 contratos JS aprobados**. Se comprobó `app.js` como ES module en el navegador integrado del PC, servido realmente por FastAPI: inicialización DECK, imports, rutas, íconos, navegación y ejecución simulada de Quantum, macro MobiGlas/mapa y REC. Sin errores ni avisos JavaScript. Los tamaños 390×844 y 844×390 no mostraron desbordamiento horizontal. **No se detectó una regresión de compatibilidad de Fase 1B que requiriera detener 2A.**

Para esas comprobaciones se añadió un preview con fixtures sintéticos en TEMP, sin lectura de configuración personal y con salida nativa/red saliente bloqueadas; sus primeras tres pruebas elevaron la suite a 202 antes de introducir vistas. La verificación usó la habilidad de control de navegador para observar e interactuar con la interfaz real, no para certificar un celular físico. Android/iOS físicos, Firewall, scripts con doble clic, Star Citizen y OBS reales no se probaron.

## 2. Arquitectura visual resultante

```text
Una página / una instancia FastAPI por configuración
├── Shell local: DECK | MFD (sin ActionClient ni API de ejecución)
│   ├── DECK adapter: muestra/oculta DOM/editor existentes, sin reiniciar
│   └── MFD view: carga diferida, header, perfil/pantalla y espacio vacío
├── Shared core existente: API, referencias de acción, feedback y preferencias
└── Backend existente: ActionService → teclado / macros / OBS / AFK
```

`app.js` sigue siendo la única inicialización DECK: un ActionClient, una consulta AFK periódica, un conjunto de listeners. El shell no vuelve a arrancarlo ni recarga el catálogo al alternar vistas. La carga MFD y sus dos listeners se reutilizan. Una importación tardía no puede revertir una elección posterior de DECK. Si falla importación/render/cambio MFD, se muestra un mensaje y DECK permanece disponible; el shell oculta MFD incluso si su limpieza falla. Reintentar un render no crea otra vista con listeners duplicados.

El adaptador preserva el formulario y la página DECK sin ejecutar botones. Activar cabina conserva las políticas previas del editor. La navegación no inicia/detiene AFK, no cancela acciones pendientes y no modifica TEST MODE. Las acciones DECK siguen usando exactamente las referencias perfil/ID y ActionService anteriores. MFD aún no tiene acciones funcionales.

## 3. Estado por dispositivo y pestaña

`core/navigation.js` guarda un objeto versionado en `nova-deck-navigation-v1`: modo, perfil/página DECK por perfil y perfil/pantalla MFD. Primero utiliza el estado propio de `sessionStorage`; si no existe, hereda la última selección de `localStorage` una sola vez. Los cambios siguientes no se propagan a otras pestañas. Dispositivos/orígenes diferentes tienen almacenamiento diferente. Datos corruptos o de otra versión se normalizan; fallos del almacenamiento nuevo no impiden navegar en memoria.

El perfil MFD es independiente del DECK. Los perfiles se toman del catálogo ya obtenido, sin crear otra fuente de configuración. Una selección desaparecida usa un perfil/pantalla disponible. El scroll de cada vista se recuerda únicamente en memoria, no como layout persistente. Las claves antiguas de tema, cabina, prueba y perfil siguen disponibles; al recargar se prioriza el perfil DECK propio de la pestaña.

No hay listeners de storage, WebSocket, sincronización de navegación o estado de conexión en vivo nuevos. Configuración compartida, conflictos de escritura y políticas de cancelación global siguen siendo los de 1A/1B.

## 4. Interfaz y compatibilidad

Se añadió una franja compacta de selector debajo de la cabecera, visible también en cabina. `styles.css`, `themes.css`, manifest e íconos existentes conservan sus hashes de Fase 0. El HTML original de DECK/editor se compara contra esa referencia, retirando únicamente los bloques añadidos de shell/MFD y normalizando el loader aprobado; no se sustituyó la referencia por un hash nuevo.

`dual-mode.css` es aditivo: MFD oscuro, grilla discreta, bordes/acento del tema, aviso ámbar y transición de 180 ms respetando reduced-motion. Ajusta solamente el espacio disponible del contenedor principal en horizontal corto para acomodar el selector sin perder scroll. MFD contiene `Overview` y `Operations`, **ambas vacías**, con aviso de desarrollo y sin datos de juego reales, estimados ni simulados. No hay módulos redimensionables funcionales todavía.

El único cambio backend es extender revalidación de caché al HTML de entrada, nuevos módulos locales y CSS, para reducir despliegues mezclados por caché. El shell tolera la ausencia de nodos MFD nuevos sin bloquear el DOM DECK anterior, muestra el aviso disponible y vuelve a DECK. No cambian APIs, modelos, acciones, macros, OBS, AFK, seguridad, dependencias ni scripts Windows.

## 5. Archivos

Modificados:

- `frontend/index.html`: bloques adicionales de selector/MFD y loader versionado.
- `frontend/assets/app.js`: ensamblado shell, adaptador y navegación local.
- `app/main.py`: revalidación del HTML y los nuevos assets.
- `tests/test_api.py`, `tests/test_deck_contracts.py`, `tests/test_frontend_modules.py`: contratos de markup/módulos actualizados, conservando la referencia DECK original.
- `README.md`: uso Dual Mode, alcance MFD y validación segura.

Nuevos:

- `frontend/assets/core/navigation.js`, `frontend/assets/shell/controller.js`.
- `frontend/assets/views/deck.js`, `frontend/assets/views/mfd.js`.
- `frontend/assets/dual-mode.css`.
- `tools/__init__.py`, `tools/preview.py`.
- `tests/test_preview.py`, `tests/test_dual_mode.py`.
- `tests/dual_mode_contracts.js`, `tests/frontend_contracts.html`.
- `docs/phase-2-results.md`, `docs/phase-2-testing.md`.

Los JSON reales y los respaldos privados de Fase 0 no se incluyen en estos cambios.

## 6. Resultados

| Validación | Resultado |
| --- | --- |
| Suite Python completa aislada | **216 passed**, 0 fallos, 0 XFAIL |
| Contratos JS originales | **20 passed** |
| Contratos JS Dual Mode | **22 passed** |
| Ejecución nativa de ambos runners ES desde FastAPI | **42 PASSED / 0 FAILED**, sin errores/avisos de consola |
| Hash de DECK CSS/temas/manifest y HTML conservado | Aprobado en suite, referencia Fase 0 intacta |
| Acciones mediante ActionService, prueba obligatoria y conflictos | Aprobado, ejecutores inertes/TEMP |
| Nuevos assets locales, MIME, caché y grafo ES sin ciclos | Aprobado |
| Navegación sin comandos/cancelación/AFK ni escrituras JSON | Aprobado con guardas y hashes de fixtures |
| Fallo MFD, import tardío y reintento sin listeners nuevos | Aprobado con dobles JS; no inyección en instalación real |
| 200 ciclos DECK/MFD y 100 montajes MFD | Aprobado con dobles JS |
| Configuración personal y backups de Fase 0 | Hashes sin cambios |

Comprobaciones adicionales **ejecutadas mediante interacción del navegador del PC**, sobre el preview seguro: 12 ciclos completos DECK/MFD, cabina en ambos modos, página DECK conservada, MFD Vulture/Operations restaurado al recargar, dos pestañas simultáneas con DECK/Prospector y MFD/Vulture independientes incluso tras recarga, borrador de editor conservado sin guardar y AFK simulado continuando al navegar (detenido explícitamente al terminar). Se comprobó también Amber Cockpit en MFD con su acento correspondiente y se restauró Dark Default. No equivalen a una certificación manual de teléfonos/tablets.

Tamaños de ventana comprobados: móvil vertical 390×844, horizontal 844×390, tablet 768×1024 y desktop 1280×800. Sin desbordamiento horizontal observado. En horizontal, la última fila DECK quedó por encima de la barra inferior después de desplazar el contenedor. El [checklist](phase-2-testing.md) detalla los casos reproducibles y pendientes.

Los errores transitorios durante desarrollo fueron dos ajustes de contratos de prueba: reconocer `import()` como sintaxis nativa, y limitar la guarda de no-cancelación a navegación (la cancelación al apagar el servidor es correcta). Se corrigieron además los casos nuevos de render MFD reintentado con listeners duplicados potenciales, limpieza fallida y scroll compartido entre vistas, con pruebas específicas. No queda un fallo esperado ni una regresión conocida en la suite final.

Hashes SHA256 protegidos antes/después:

```text
buttons.json y su copia Phase 0:
2e08e823592fceb3976b8eb7b46ef172eba8f323c2a59ca3dc194881cb439514
settings.json y su copia Phase 0:
e1daad4be8230c632f9e3d122a7549041893417cf24f24ed8948c45f8e138bae
manifest privado Phase 0:
a9dcfb76c4133685bdc8c866f137a306f09374d79da1625e1139db73e12ec853
```

## 7. Riesgos y pruebas pendientes

- Android, Safari iOS/iPadOS, teclado/gestos táctiles, suspensión, pantalla completa/accesos de inicio, LAN/Firewall y los scripts Windows con doble clic requieren pruebas físicas. No se marcan aprobados.
- Se deshabilita el anclaje automático del contenedor para conservar el scroll propio de cada vista. La inercia táctil y alternar durante un desplazamiento nativo en curso requieren validación física; los tamaños de ventana no certifican ese comportamiento.
- Navegadores antiguos sin ES modules/import dinámico no están certificados. Sin persistencia web disponible, la navegación nueva funciona en memoria pero las preferencias anteriores mantienen su dependencia existente de localStorage.
- Cambiar IP/puerto/origen, borrar datos del navegador o cerrar una sesión privada puede perder preferencias. El estado por pestaña no se exporta en un backup del servidor.
- Un AFK real previo continúa al navegar, por diseño; MFD no incluye una nueva parada de emergencia. Volver a DECK para utilizar los controles de seguridad ya existentes.
- El backend y las ediciones son compartidos; sigue siendo necesaria una sola instancia por configuración. No hay descubrimiento, bloqueo nuevo de procesos ni sincronización en tiempo real.
- Fallas del shell/DECK compartido no se aíslan como fallas MFD; por eso se prueban el DOM y los módulos obligatorios. La recuperación probada se refiere a MFD.
- El contenedor MFD no es todavía un sistema de grid/widgets ni guarda configuraciones visuales. Las pantallas son solo navegación de ejemplo.
- Todo sigue limitado a LAN confiable, sin login. No exponer el puerto a Internet, redes públicas, DMZ o túneles.

## 8. Propuesta de Fase 3 — requiere autorización

1. **3A: contrato de persistencia separado.** Definir archivo/esquema versionado para pantallas/layouts MFD por perfil y clase de dispositivo (celular/tablet/escritorio), sin migrar `buttons.json`. Validación estricta, revisiones/If-Match, backups, escritura atómica y recuperación mediante el almacén existente. Extender export/import preservando secretos OBS y compatibilidad con backups anteriores.
2. **3B: registro y ciclo de vida de widgets.** Tipos con descriptor, versión, validación, mount/update/unmount/dispose, límites de recursos y contención de fallos por widget. Referencias de acciones por perfil/ID, nunca teclas arbitrarias desde un widget. Mantener un único ActionService y la política de prueba/cancelación global.
3. **3C: primeros widgets pequeños.** Comenzar, previa aprobación, con checklist manual y panel de botones reutilizados. Etiquetar datos como reales del backend local, introducidos manualmente o estimados; ningún dato de juego sin una fuente verificable. Estado de conexión en vivo continúa pendiente salvo autorización aparte.
4. **3D: editor visual incremental.** Añadir/ordenar/configurar widgets y adaptar tamaño al dispositivo; vista previa inerte, validar antes de guardar y detectar conflictos concurrentes sin sobrescribir. No introducir framework pesado.
5. **Criterios de aceptación.** Conservar las 216 pruebas Python y 42 contratos JS; agregar corrupción/versiones desconocidas, roundtrip backup, referencias huérfanas, cambios simultáneos, widget fallido sin bloquear vecinos/DECK, unmount sin listeners/timers residuales, prueba sin salida real y layouts independientes. Completar primero el checklist físico de Fase 2.

**Fase 3 no está implementada. Se requiere revisión y autorización antes de continuar.**
