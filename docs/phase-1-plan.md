# Propuesta de Fase 1 — Bases Dual Mode, pendiente de autorización

Este documento es un plan. Fase 0 no implementa selector, módulos JS nuevos, revisiones de configuración, datos operacionales ni widgets.

## Objetivo y límites

Preparar dos entornos visuales dentro de la misma app FastAPI y JavaScript sin framework, manteniendo DECK como entorno predeterminado. MFD inicialmente tendrá solo una pantalla vacía explicativa, sin instrumentos, cálculos, telemetría ni estado de conexión en vivo. No cambiar el diseño del panel DECK ni migrar `buttons.json`.

Separar dos trabajos revisables: **1A, estabilización de persistencia/simulación**, y **1B, shell Dual Mode y extracción de componentes compartidos**. Aprobarlos explícitamente antes de comenzar. No avanzar a widgets automáticamente.

## 1A. Puertas de seguridad necesarias

1. **Persistencia:** nombres de backup únicos independientemente del reloj, archivos temporales únicos y coordinación de backup + lectura + modificación + guardado dentro de una transacción lógica. Importación, CRUD y ajustes AFK deben compartir esa coordinación; un lock aislado de `ButtonConfig` no basta. Usar una sola instancia servidora/worker para el almacenamiento JSON; procesos adicionales requieren un lock entre procesos o cambiar de almacenamiento, no solo `RLock`.
2. **Errores de settings:** validar objetos raíz y secciones antes de acceder a ellos, con diagnóstico claro, sin reescribir el archivo inválido. Definir fallback consistente sin exponer credenciales.
3. **Conflictos de configuración:** revisión calculada por servidor sobre el snapshot persistido; enviarla al lector con ETag y exigir `If-Match` al editar, importar o modificar settings. Comparar y guardar bajo la misma coordinación. Respuesta `412` ante revisión obsoleta, `428` si falta precondición; nada escrito y borrador conservado. Un lock evita archivos corruptos, no ediciones obsoletas.
4. **Compatibilidad del editor:** actualizar las peticiones del frontend para enviar revisión, sin modificar su diseño. Las pestañas con JS antiguo necesitarán recargar y recibir un mensaje claro ante `428`. No prometer detección de conflictos si dejamos habilitadas rutas legacy que escriban sin precondición. El JSON puede seguir intacto: la revisión no necesita un campo nuevo en `buttons.json`.
5. **Simulación y AFK:** conservar prioridad del bloqueo global del servidor; definir por separado qué ocurre si ya existe un ciclo AFK real y otro dispositivo solicita prueba. Recomendación: no cambiar silenciosamente un ciclo compartido, informar su modo y exigir parada/reinicio explícitos. Un preview MFD jamás habilitará AFK ni despachará comandos. Requiere aprobación por su efecto en el comportamiento actual.

Criterios: retirar los cuatro XFAIL después de corregir sus causas; pruebas concurrentes reales del editor/backup usando únicamente archivos temporales; una edición obsoleta rechazada sin escritura; importación y rollback coherentes con otras mutaciones. Ningún cambio en parser, orden/pausas/hold de macros ni protocolo de acciones OBS.

## 1B. Componentes compartidos y dos entornos

La dependencia propuesta es:

```text
Shell + preferencias por navegador
├── DECK: renderizado/editor actuales
└── MFD: shell inicial, sin widgets
        │
        └── Controles compartidos / API de comandos
            └── Backend: catálogo → validación → política de prueba → executor existente
```

- **Shell:** selector DECK/MFD, activación/desactivación del entorno y limpieza de eventos/timers. No montar dos listeners sobre un mismo control ni duplicar el poll AFK actual.
- **Estado por cliente:** `deck.profile/page` y `mfd.profile/screen` independientes; modo/layout/theme/cabina almacenados localmente. Preservar las cuatro claves actuales y agregar una clave versionada para modo/MFD; no guardar una selección global en servidor. Default DECK si no hay preferencia o MFD no está disponible.
- **API compartida:** cliente HTTP, manejo de errores, catálogo, referencia de acción y dispatch únicos. Congelar `(profile_id, button_id, test_mode)` al pulsar, no después de una operación asíncrona o cambio de perfil.
- **Backend compartido:** extraer un servicio de ejecución solo si conserva exactamente validación, códigos de error, respuesta y locks existentes. Ambos entornos llaman al mismo servicio; no un teclado/OBS/controller AFK adicional por dispositivo o modo.
- **UI compartida:** controles reutilizables, log/feedback y variables CSS existentes. Acotar estilos MFD a su contenedor para evitar afectar DECK.
- **Estado compartido futuro:** repositorio operacional separado del estado de navegación. REST inicialmente, revisión por dato/snapshot; no push ni indicadores “en vivo” en esta fase. Procedencia obligatoria y nunca telemetría simulada presentada como real.

## Estructura propuesta, introducida de manera gradual

```text
app/
├── main.py                    # ensamblado; rutas actuales conservadas
├── config.py / models.py      # contratos legacy conservados
├── services/
│   ├── actions.py             # fachada para ejecutores existentes
│   └── configuration.py       # coordinación/revisiones, tras aprobación 1A
├── keyboard.py / obs.py / afk.py / backup.py / settings.py
└── mfd/                       # reservado para fases posteriores
frontend/
├── index.html                 # shell sin rediseñar DECK
└── assets/
    ├── app.js                 # bootstrap/adaptador durante separación
    ├── core/                  # API, preferencias, referencias de acciones
    ├── deck/                  # render/editor extraídos incrementalmente
    ├── mfd/                   # solo shell en Fase 1
    ├── styles.css / themes.css # criterios actuales conservados
    └── mfd.css                # estilos encapsulados
config/
├── buttons.json / settings.json # sin migración de catálogo
└── mfd-layouts.json           # propuesto para una fase posterior, no crear ahora
tests/
├── fixtures/                  # configuraciones y línea base sintéticas
├── conftest.py                # aislamiento obligatorio
└── test_*                     # gate DECK + nuevos contratos autorizados
docs/
```

No crear todas estas carpetas vacías por adelantado. Extraer primero cliente API y preferencias, después renderer/editor, una parte por cambio verificable. Sin bundler, dependencias Node ni React. Los módulos ES se sirven localmente desde FastAPI; revisar orden de inicialización y cache busting al cambiar el bootstrap.

## Contratos para widgets/editor — fases posteriores, no Fase 1

- Registro estático de tipos de widget: descriptor, versión, esquema de opciones, renderer, editor, cleanup y fuentes de datos admitidas. No ejecutar JavaScript/Python procedente del JSON.
- Identidad estable por instancia: `widget.id`; referencias a controles con perfil + ID. Iconos sujetos a rutas locales válidas. Advertir referencias borradas/renombradas/movidas.
- Layouts separados por perfil, pantalla y clase de dispositivo (`phone`, `tablet`, `desktop`); variantes vertical/horizontal cuando corresponda. IDs de widget estables entre variantes; posición/tamaño no determinan identidad. Clase elegida por navegador con override local, no configuración global del servidor.
- Editor: selección, crear/configurar/duplicar/mover/redimensionar/borrar con confirmación; borrador local y preview inerte; guardar solo tras validación de esquema + referencias + revisión. Ante conflicto: conservar borrador, ofrecer recargar o comparar; nunca sobrescribir silenciosamente.
- Persistencia nueva versionada y backup/restauración compatibles: backups v1 importables sin MFD, nueva versión explícita cuando se agregue configuración MFD. No ocultar widgets dentro del formato legacy ni exportar passwords por defecto.
- Datos: objeto con valor, unidad, origen, fuente y timestamp. “Real” solo para una fuente verificable; origen del comando/ACK no demuestra estado de nave. Falta de datos visible, no valores ficticios.

## Orden incremental y aceptación

| Paso | Resultado | Pruebas y criterio de aceptación |
|---|---|---|
| 1A.1 | Backup/guardado coordinados y settings validados | Causas BASE-01/04 corregidas; pruebas de colisión/concurrencia/rollback sin XFAIL. |
| 1A.2 | Revisiones y conflicto visible | Dos lectores, una escritura exitosa, segunda obsoleta rechazada; JSON intacto y borrador conservado. |
| 1A.3 | Política de simulación/AFK acordada | Payload no elude bloqueo global; ninguna acción real en preview/test; comportamiento compartido documentado. |
| 1B.1 | Servicios/clientes extraídos | Mismo contrato DECK y salidas inertes; sin dobles timers/locks/clientes OBS. |
| 1B.2 | Selector + shell MFD vacío | Arranque DECK; celular DECK/tablet MFD; navegación/perfil privados; MFD vacío no dispara comandos. |
| 1B.3 | Preferencias y responsive comprobados | Recarga/orientación con modo correcto; fallback DECK; checklist visual antes/después; colores y cabina DECK conservados. |

La línea base visual de Fase 0 dejará de coincidir deliberadamente al extraer JS o agregar selector. Antes de actualizar sus hashes, separar pruebas de invariantes visuales DECK de la nueva estructura y verificar el checklist con comparación de capturas. No desactivar la prueba para hacer pasar la suite.

## Riesgos y decisiones que requieren aprobación

- Aplicar revisiones a todas las escrituras mejora seguridad multiusuario pero exige recarga de clientes antiguos; dejar escrituras sin precondición invalida la garantía de conflicto.
- Un mismo PC recibe acciones de todos los dispositivos; conservar serialización de teclado/macros. No introducir colas, cancelación ni ejecución paralela de macros sin una aprobación específica.
- AFK es compartido: el selector de un teléfono no debe detener o cambiar automáticamente un ciclo del otro. La seguridad de un servidor entero en test y la preferencia test de un solo cliente son políticas diferentes.
- Renombrar IDs o mover perfiles puede romper referencias futuras: solución explícita de referencias, no migración silenciosa de controles.
- JSON coordinado en un proceso es suficiente inicialmente, no en varios workers. Base de datos solo si se aprueba posteriormente; no necesaria para el selector.
- No hay autenticación. Mantener red local confiable, firewall privado, nada de puertos públicos/túneles. Los nuevos endpoints deben conservar estas restricciones y no servir archivos privados.

La siguiente autorización debería indicar si incluye **1A y 1B**, especialmente cambios de precondiciones de escritura y política AFK. Hasta esa autorización, se detiene el trabajo funcional.
