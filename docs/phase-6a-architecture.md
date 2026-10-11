# Fase 6A — Plantilla Ship Operations / Reclaimer

Base: Fase 5 `a580e55`. Rama: `codex/ship-operations-reclaimer-phase-6a`. Implementación exclusiva de Fase 6A, sin publicar/fusionar ni activar la plantilla sobre configuraciones personales. La validación física pendiente fue autorizada expresamente antes de modificar funcionalidad.

## Componentes e invariantes

```text
MFD Designer → TemplatePicker → TemplateClient → API MFD
                                               ↓
                      TemplateService → Designer/Registry existentes
                                               ↓
                  backup + ConfigStore.replace_many (journal/rollback)

Preview → WidgetHost + LocalPreview (solo memoria, sin ActionService)
Runtime → WidgetHost + Action Group → ActionService existente
                      Checklist / Manual Data → persistencia existente
```

- `app/mfd/templates/reclaimer.py`: definiciones propias y procedimientos genéricos del operador; no hotkeys, estados, capacidades o telemetría. Plantilla registrada en código, no plugins/código en JSON.
- `app/mfd/templates/service.py`: catálogo, preparación pura y transacción opt-in. Reutiliza revisión/lock, validadores, resolución de referencias, backup y recuperación existentes; no crea otro motor ni servidor.
- `frontend/assets/core/template-client.js`: transporte con revisión explícita; nunca ejecuta comandos/reintenta escrituras.
- `frontend/assets/mfd/template-picker.js`: destino/origen/controles, preview local, confirmación y cancelación. El ACK vuelve al diseñador existente. Los listeners/hosts se eliminan al suspender/renderizar; navegar no inicia/detiene AFK.
- `frontend/assets/views/mfd.js`: cerrar el diseñador refresca las opciones de perfiles desde el catálogo confirmado sin adoptar el perfil de diseño ni modificar navegación ajena. No hay sincronización en vivo.
- Solo tres tipos de widget existentes. ActionService, hotkeys, macros, OBS, AFK, scripts Windows, DECK CSS/temas y markup DECK original permanecen sin cambios.

## Pantallas y referencias

Bridge contiene Action Group opcional, preflight, referencia y observaciones. Salvage contiene preparación, operación, RMC/Construction Materials en SCU y observaciones. Cargo contiene tipo de material, SCU declarados, contenedores, organización, descarga/cierre y observaciones. Navegación mediante SCREEN existente: no se inventa un cuarto widget.

Referencias DECK por `profile_id + button_id`, dentro del perfil destino; nunca teclas en el template. Selección de hasta 12 referencias válidas. Sin selección se omite el grupo. Crear Reclaimer requiere origen explícito: clona sus páginas/botones preservando IDs dentro del nuevo ámbito de perfil y valida el catálogo completo antes de escribir. No hay botones inventados ni cambios a otros perfiles.

IDs de pantalla `reclaimer-bridge`, `reclaimer-salvage`, `reclaimer-cargo`; sufijos ascendentes ante colisión. IDs de widget/step estables dentro de cada ámbito. Incorporar nuevamente agrega otra definición independiente, sin copiar progreso/valores. La pantalla inicial existente se preserva; un perfil vacío inicia en Bridge. Las cinco variantes tienen grillas independientes, mínimos y posiciones no superpuestas; en poco espacio se conserva el stack seguro del renderer actual.

## Manual Data Display versión 2 explícita

La versión 1 continúa exclusivamente numérica, sin cambio de comportamiento. El registro admite la versión 2 del mismo tipo, con `valueType: number | text` obligatorio, `maxLength: 1–2000` (default backend 500) y reglas numéricas heredadas. Texto no admite unidades ni límites numéricos. La plantilla utiliza `maxLength: 1000`. Strings literales, controles binarios rechazados; salida por textContent/textarea, nunca innerHTML/eval. En navegador el cómputo UTF-16 puede ser más conservador que el de puntos de código del backend para emojis.

Ejemplo de un widget nuevo de texto:

```json
{
  "id": "salvage-notes",
  "kind": "manual-data-display",
  "version": 2,
  "config": {
    "label": "Observaciones",
    "description": "Registro manual; no telemetría",
    "valueType": "text",
    "maxLength": 1000,
    "unit": "",
    "minimum": null,
    "maximum": null,
    "precision": 2
  }
}
```

No migración automática: elegir Texto en el diseñador cambia explícitamente ese widget a v2, con confirmación de formato y análisis de registros antes del guardado. IDs/layouts/progreso compatible permanecen; datos incompatibles se archivan con confirmación mediante el reconciliador existente. `schemaVersion: 1` de los documentos y backup envelope v2 no cambian. Un downgrade a código sin v2 lo representa como no soportado/inactivo, no convierte texto a números; usar copia original previa al guardado para volver atrás.

## API y transacción

| Ruta | Efecto |
| --- | --- |
| GET `/api/mfd/templates` | Catálogo, perfiles, referencias y revisión. Sin claves de hotkey/macros/passwords |
| POST `/api/mfd/templates/reclaimer/preview` | Preparación validada, misma revisión y tres pantallas. Sin archivos ni backup |
| PUT `/api/mfd/templates/reclaimer` | Confirmación, validación, backup previo y transacción recuperable |

POST/PUT requieren `If-Match` capturado y las protecciones de origen/tamaño actuales (2 MB); responden ETag y no-store. Payload estricto: `targetProfileId`, `sourceProfileId`, `createProfile`, `templateVersion: 1`, `actionIds`, `confirmed`. Solo PUT con `confirmed: true` incorpora. Falta de revisión 428, revisión obsoleta 412, falta de confirmación 409, datos inválidos 422, fallo de backup/recuperación 503. No comodines ni reintento automático.

Preparación y commit se realizan bajo el lock/revisión global de los cuatro documentos. Se añaden pantallas a una copia validada; datos/archivos operacionales existentes permanecen byte a byte. Si hay perfil nuevo se escriben `mfd` y `buttons` en la misma transacción `replace_many`; fallar la segunda escritura restaura ambas. Backup previo conserva configuración completa. Si hay errores de disco/recuperación se aplican las protecciones del núcleo existente. Límites de pantallas/documentos/archivos no se saltan.

## Datos y dispositivos

Cada registro sigue ligado a perfil/pantalla/widget, con source manual, updatedAt y provenance. No hay operación/sesión compartida, inventario automático ni enlace entre SCU de Salvage y Cargo. Marcar pasos no ejecuta comandos. Preview reemplaza todos los servicios por memoria/simulación, no copia datos reales ni guarda sus valores durante la incorporación.

Navegación/pantalla/layout por dispositivo/pestaña; configuración y registros persistidos compartidos por el backend. Otro guardado puede invalidar un borrador del mismo o de otro dispositivo: se conserva el borrador y se exige recarga explícita. Usar una instancia/worker por configuración, no editar JSON externamente durante transacciones. Los backups privados pueden contener OBS password; no publicar ni exponer a Internet.
