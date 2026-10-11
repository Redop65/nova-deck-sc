# Fase 5 — MFD Visual Designer

Base: Fase 4 `543984e`. Rama: `codex/mfd-visual-designer-phase-5`. Una app FastAPI, módulos ES nativos, sin frameworks nuevos, editor exclusivamente MFD y CSS adicional acotado. ActionService, hotkeys, macros, OBS y AFK no cambian.

## Componentes

| Componente | Responsabilidad |
| --- | --- |
| `core/designer-client.js` | Transporte de lectura, validación y guardado con revisión capturada. Sin ejecución. |
| `mfd/designer-draft.js` | Borrador puro de un perfil; IDs, operaciones de pantallas/widgets y geometría independiente. |
| `mfd/designer.js` | Catálogo, propiedades, acciones DECK, pasos, límites, controles táctiles, mouse y conflictos. |
| `mfd/local-preview.js` | Servicios exclusivamente en memoria; no acepta transporte ni ejecutor externo. |
| WidgetHost / LayoutRenderer | Reutilizados en preview; el canvas usa el mismo planificador de geometría. |
| `app/mfd/designer.py` | Validación y reconciliación de datos; transacción de perfil + datos operacionales. |
| ConfigurationStore / BackupManager | Locks existentes, revisión opaca global, backup privado, escrituras atómicas y journal recuperable. |

Al abrir el editor se desmonta WidgetHost normal y se oculta la vista runtime. Sus listeners pendientes pierden su contexto activo. La preview tiene un host separado con acciones y escritura simuladas en memoria; ni siquiera envía `/api/commands` en modo prueba. Los valores empiezan vacíos, sin afirmar un estado de la nave. El editor no accede a ActionService ni a AFK. Una acción/AFK iniciada previamente puede continuar bajo la política aprobada: editar/navegar no equivale a cancelar el PC.

El diseñador se construye una sola vez. Desmontar MFD elimina sus listeners de DOM y su host de preview; el borrador se conserva en memoria. Remontar reconstruye controles sin repetir la carga ni acumular listeners. Cerrar el editor vuelve al runtime; reabrir conserva su borrador hasta descartarlo/recuperarlo. Recargar/cerrar navegador pierde borradores. Durante validación/guardado se bloquean los controles; cambiar a DECK no cambia el ámbito del guardado pendiente.

## Definición y datos

Se mantienen los documentos, perfiles, IDs y layouts existentes. Extensiones opcionales del esquema 1:

```json
{
  "id": "default",
  "initialScreenId": "overview",
  "screens": [{
    "id": "overview",
    "name": "Bridge",
    "widgets": [{
      "id": "cargo-manual",
      "kind": "manual-data-display",
      "version": 1,
      "visual": {"accent": "theme", "presentation": "large"},
      "config": {"label": "Cargo", "description": "Introducido por el operador", "unit": "SCU", "precision": 2, "minimum": 0, "maximum": 10000}
    }]
  }]
}
```

Fragmento ilustrativo: el guardado del diseñador exige las cinco variantes completas con una posición por widget. Los defaults de campos opcionales se normalizan en memoria; GET nunca migra/escribe archivos. Acentos de widget: theme/cyan/amber; presentación: standard/compact/large. Se rechazan campos arbitrarios. Las configuraciones de tipos son declarativas; el registro de fábricas permanece explícito en código, sin plugins importables por JSON.

Las acciones se eligen del catálogo DECK del mismo perfil. El editor guarda referencias, no hotkeys/macros/credenciales OBS. Referencias borradas, inválidas o de otro perfil muestran advertencia y quedan inertes; pueden conservarse tras revisar avisos, nunca se sustituyen. El backend vuelve a resolverlas al validar; la ejecución normal sigue validando el catálogo actual a través de ActionService.

IDs de perfil corresponden a DECK; pantalla única dentro del perfil; widget único dentro de pantalla; paso único dentro de checklist. Editar texto/orden conserva IDs. Duplicar pantalla renueva ID de pantalla y widgets y remapea las cinco grillas. Duplicar widget renueva su ID; los IDs internos de pasos pueden mantenerse, pues pertenecen al nuevo ámbito. Ninguna duplicación copia registros operacionales. Cambiar tipo reinicia la configuración específica tras confirmación, conserva el ID y exige revisar mínimos en cada variante, sin mover otras automáticamente.

## Geometría

Cinco grillas independientes: phone-portrait, phone-landscape, tablet-portrait, tablet-landscape y desktop. Coordenadas enteras, snap lógico, mínimos del registro, límites 1–120 y no solapamiento. Los cambios inválidos dejan intacta la geometría anterior. La reparación es explícita y por variante: conserva placements válidos, coloca los restantes en espacio libre, puede aumentar filas hasta 120 y no reduce controles. Falla sin cambios parciales si no hay espacio.

El canvas usa filas de 64px, separación de 12px y columnas de al menos 72px: tres columnas cubren el mínimo físico de 240px. Tiene scroll propio, no reduce la página ni el tamaño del texto. Mouse: asas con pointer capture, vista provisional y guías; solo commit al soltar una geometría válida. Cancelación limpia la propuesta. Touch no captura el gesto ni bloquea scroll: flechas, dimensiones y controles ± son el camino principal. La preview ofrece anchos de referencia 390/844/768/1024/1280; el runtime sigue usando Auto/manual y fallback de Fase 4.

## Transacción y conflictos

API nueva (mismo origen, límites existentes, sin CORS abierto):

| Ruta | Operación |
| --- | --- |
| GET `/api/mfd/designer/profiles/{id}` | Perfil, registros del ámbito, catálogo de acciones/tipos y revisión. No crea archivos. |
| POST `/api/mfd/designer/profiles/{id}/validate` | Validar borrador con `If-Match`; devuelve efectos mínimos, claves de confirmación y avisos. No backup/escritura. |
| PUT `/api/mfd/designer/profiles/{id}` | Guardar coherentemente el perfil completo con `If-Match`, revisión numérica y confirmaciones exactas. |

Payload: `{profile, documentRevision, confirmations: []}`. La ruta y el ID del perfil deben coincidir. `428` sin revisión; `412` si cambiaron cualquiera de los cuatro documentos o la revisión numérica; `422` inválido; `409` falta confirmación exacta de efectos; `503` backup/persistencia fallida. GET/ACK tienen ETag y no-store. La validación requiere revisión para que el análisis de efectos corresponda a un estado concreto. Si cambia algo entre validación y PUT, se rechaza; no hay reintento/fusión automática.

El backend reemplaza solo el perfil solicitado en el documento completo, preservando los demás. Antes de reemplazar: valida configuración, calcula efectos, valida datos resultantes y crea backup privado completo. Si falla cualquier escritura, el journal anterior restaura todos los archivos involucrados. El ACK se devuelve solo tras commit. Archivo corrupto no se sobrescribe automáticamente.

La UI captura revisión al cargar. `REVISAR ACTUAL` es una comparación JSON de solo lectura, no un merge ni una renovación de revisión. `RECUPERAR GUARDADO` requiere descartar explícitamente el borrador y adoptar el snapshot nuevo. Las navegaciones de otros dispositivos no se sincronizan; solo se comparten configuración y datos. No hay estado de conexión en vivo.

## Protección y recuperación de datos

Los registros activos viven en `mfd-data.records`, no en la definición. Eliminar pantalla/widget, retirar pasos con progreso o cambiar a unidad/límites/tipo incompatible requiere confirmación del efecto calculado. El original se conserva en `archives`:

```text
{id, record: <registro original>, screen: <definición anterior>, createdAt, reason}
```

Los registros archivados pueden referenciar ámbitos que ya no existen; no se montan ni se ejecutan. Mantienen valor, fecha y procedencia originales. Checklist conserva confirmaciones de IDs presentes, agrega pasos nuevos como false; al quitar IDs archiva el original y conserva el progreso compatible. Valores incompatibles se archivan y dejan el dato activo vacío, sin conversión ni redondeo.

Máximo 1000 archivos históricos y 2 MB por documento. El preflight usa un presupuesto conservador para evitar crear un archivo protector excesivo; después se valida el tamaño exacto normalizado. No hay purga automática. Si no cabe, se rechaza sin modificar archivos; exportar y revisar antes de cualquier mantenimiento manual.

Recuperación normal: importar el backup v2 previo desde DECK. Restaura la configuración completa, no mezcla un registro con cambios posteriores; crear otro respaldo antes. Aún no hay restauración selectiva desde `archives`. Backups privados pueden contener password OBS; archivos históricos/exportaciones pueden contener datos manuales privados. Solo LAN confiable, sin puertos públicos ni publicación de `config/backups/`.

Compatibilidad: documentos anteriores se leen sin migración, DECK no cambia y backup v1 sin MFD lo conserva. Los lectores estrictos anteriores a Fase 5 no reconocen extensiones nuevas del esquema 1. Un downgrade requiere copia JSON original previa a Fase 5, no asumir que un backup normalizado por Fase 5 será legible por código antiguo. Valorar esquema 2/migración explícita antes de extensiones estructurales de Ship Operations.
