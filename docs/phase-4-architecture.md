# Fase 4 — MFD Widget Engine

Rama `codex/mfd-widget-engine-phase-4`, basada en Fase 3 `c7d7e96`. Una app FastAPI, módulos ES nativos, sin dependencias nuevas. DECK conserva su diseño y motor. No se activa una demo en archivos personales.

## Componentes y flujo

```text
app.js (composición y políticas existentes)
  ├─ DECK → ActionClient → /api/commands → ActionService → controladores existentes
  └─ vista MFD (navegación por dispositivo)
      └─ WidgetHost (un host, generaciones y dispose)
          ├─ WidgetRegistry (tres factories registradas explícitamente)
          ├─ LayoutRenderer (geometría, sin ejecución ni persistencia)
          ├─ Action Group → mismo ActionClient / ActionService
          └─ Checklist / Manual Data → cliente MFD → WidgetRuntime
              → MfdService → ConfigurationStore / BackupManager de Fase 3
```

`app/mfd/widgets.py` define contratos, versiones, capacidades y mínimos. `runtime.py` resuelve el catálogo actual y registros; `api.py` expone snapshots coherentes bajo el lock existente. `frontend/assets/mfd/` contiene registro, host, renderer, UI, sesión de datos y tres factories. `core/mfd-client.js` reutiliza el transporte HTTP y su callback de revisión. Las vistas/shell siguen sin conocer endpoints ni ejecutar directamente.

Cada instancia se identifica por **perfil + pantalla + ID de widget**. El ID es único dentro de la pantalla, como en Fase 3; se puede repetir en otra pantalla/perfil sin compartir progreso. Los IDs de pasos no dependen de su posición ni etiqueta. No renombrarlos para conservar historial.

## Contrato de definición — aditivo, schemaVersion 1

```json
{
  "id": "flight-controls",
  "kind": "action-group",
  "version": 1,
  "config": {
    "title": "FLIGHT CONTROLS",
    "description": "Comandos, no estados observados",
    "actions": [
      {"profile_id": "default", "button_id": "landing-gear"},
      {"profile_id": "default", "button_id": "mobiglas-to-map"},
      {"profile_id": "default", "button_id": "obs-record"}
    ]
  }
}
```

Las referencias antiguas `{id, kind}` siguen leyéndose: versión implícita 1, configuración vacía. Un tipo futuro/desconocido presenta tarjeta de error inerte; no carga código. No se migran ni reescriben archivos al leer. No hay scripts, HTML, URLs de módulos, hotkeys ni macros declaradas en el widget.

El **esquema documental** sigue validando JSON finito, tamaño, perfiles, IDs, referencias de layout y coordenadas. Los **contratos semánticos** del registro validan cada widget por separado: título, pasos únicos, referencias de acciones, precisión/rango. Un error semántico se devuelve para esa tarjeta, no invalida sus vecinos. Por esta razón un PUT/importación puede conservar una definición desconocida o con config inválida: queda visiblemente inerte hasta corregirla, nunca se interpreta como código. Un documento estructuralmente inválido sí se rechaza y conserva el original.

| Tipo v1 | Mínimo lógico / píxeles | Capacidades | Fuente |
| --- | --- | --- | --- |
| action-group | 3×3 / 240×180 | execute-reference | feedback de comando, no telemetría |
| operations-checklist | 3×4 / 240×240 | read-data, write-manual, reset-confirmed | manual |
| manual-data-display | 3×3 / 240×200 | read-data, write-manual | manual |

El backend es la autoridad de validación y resolución. El frontend valida además el contrato de montaje; ambos registros son explícitos y sus metadatos se prueban. Un futuro tipo requiere implementación y pruebas en ambos registros, no editar solamente JSON.

## Action Group y seguridad

- Cada control referencia `profile_id` / `button_id`, dentro del mismo perfil de su pantalla. No hereda acciones de Default ni de la selección DECK de otro dispositivo.
- Se resuelve el nombre/tipo/deshabilitado desde el catálogo. Referencia inexistente, inválida o de otro perfil: control deshabilitado y motivo visible. Sin sustituciones.
- Hotkeys, holds, macros/pausas y OBS pasan por el **mismo** `/api/commands` y `ActionService`. Este vuelve a comprobar el catálogo al ejecutar, por si el botón fue borrado/deshabilitado después de cargar MFD.
- Importar, montar, redimensionar, recargar, cambiar perfil/pantalla/modo nunca ejecuta acciones. Solo una pulsación explícita; se bloquea una segunda mientras su request está pendiente. No hay reintentos automáticos.
- TEST MODE, servidor forzado a prueba, preview y editor DECK aún abierto (incluso oculto en MFD) fuerzan simulación. Contexto ausente/defectuoso también simula. Un getter de solo lectura en el adaptador DECK conserva la señal de edición al ocultarlo; no cambia el editor.
- El control TEST y la parada compartida siguen en DECK. Navegar no detiene/reinicia AFK ni cancela una acción ya solicitada. Cancelación global, liberación de teclas y generaciones del motor son las existentes; no hay segundo ejecutor.
- El feedback distingue SIMULADO / COMANDO ENVIADO y aclara que no confirma el estado de la nave. No hay lámparas de puertas/escudos ni instrumentos ficticios.

El modo prueba del navegador sigue siendo local, no un bloqueo de otros dispositivos. La API antigua conserva su comportamiento y no conoce un «editor global». Para garantía del servidor completo, `--test-mode`; para aislamiento de **archivos** y salida, preview. No confundir ninguno con autenticación.

## Operations Checklist

```json
{
  "id": "preflight",
  "kind": "operations-checklist",
  "version": 1,
  "config": {
    "title": "Preflight",
    "description": "Confirmaciones manuales del operador",
    "steps": [
      {"id": "route-reviewed", "label": "Revisar ruta"},
      {"id": "cargo-reviewed", "label": "Revisar carga"}
    ]
  }
}
```

Los pasos se muestran en el orden declarado. Marcar/desmarcar solo edita el borrador; **GUARDAR** persiste. El avance es un conteo de confirmaciones, no observaciones del juego. Sin registro: casillas sin confirmar y «NO DISPONIBLE / Sin dato guardado», nunca progreso adquirido del juego. REINICIAR pide confirmación; su petición incluye `reset: true, confirmed: true` y todos los pasos false. Cancelar el diálogo no escribe nada. No envía teclas al marcar ni guardar.

El endpoint exige exactamente los IDs actuales y booleanos estrictos. Si una edición externa añadió/quitó pasos y el dato guardado ya no coincide, la tarjeta muestra error: no se eliminan confirmaciones históricas automáticamente. Revisar definición/datos explícitamente.

## Manual Data Display

```json
{
  "id": "recovered-cargo",
  "kind": "manual-data-display",
  "version": 1,
  "config": {"label": "Carga recuperada", "unit": "SCU", "minimum": 0, "maximum": 10000, "precision": 2}
}
```

Valor finito int/float, no bool/texto/fórmulas, límites opcionales inclusivos y precisión entera 0–6 (default 2). La interfaz admite coma decimal; la API recibe número JSON. No redondea silenciosamente. GUARDAR asigna fuente **manual**, unidad declarada, fecha UTC y procedencia del servidor; el cliente no puede falsificar estos campos. Un registro con unidad/tipo/rango incompatible muestra error, no se convierte automáticamente.

Se distinguen MANUAL, OBSERVADO, CALCULADO, SIMULADO y NO DISPONIBLE. Las etiquetas de registros existentes se preservan al leer; esta fase **no obtiene** datos observados ni calcula/simula telemetría. Una entrada explícita del usuario crea/reemplaza el dato con fuente manual. Ausencia no se representa como cero.

## Persistencia y conflictos

Definiciones en `mfd.json`; registros en `mfd-data.json`, excluido de Git. No se duplican acciones ni se escriben buttons/settings desde estos widgets. Registro estable derivado del hash de la tupla de IDs; una colisión o varios registros del mismo scope producen error, no elección arbitraria. Otros registros/pantallas/perfiles se preservan.

Un snapshot incluye ETag opaco de los cuatro archivos. Cada sesión de widget conserva **su revisión de borrador**, no la última revisión global del navegador. PUT con If-Match: `428` ausente, `412` obsoleto. La escritura modifica solo el registro solicitado y reutiliza validación completa, incremento de revisión numérica, backup previo, reemplazo atómico y recuperación de Fase 3. No devuelve credenciales OBS ni backups privados.

La revisión es conservadora/global: guardar un checklist puede invalidar el borrador de un valor manual vecino, incluso en la misma pantalla. Ante conflicto se conserva el formulario y no se reintenta. **RECARGAR DATOS** es explícito y pide confirmar si hay borrador; después se puede volver a editar/guardar. No se eleva la revisión de borradores vecinos por el éxito de uno. Si cambió la definición, la recarga de datos tampoco valida el borrador: exige **RELOAD MFD** para cargar el nuevo contrato.

Los borradores de widgets no se conservan al desmontar/cambiar pantalla, RELOAD MFD o recargar el navegador. Guardar primero. Se conserva la navegación local por dispositivo/pestaña; los datos guardados son compartidos, sin polling ni actualización en vivo. Un cambio ajeno se ve al recargar datos/pantalla y nunca navega otro dispositivo.

Si mfd-data está dañado, Action Group permanece disponible y los widgets de datos presentan error. Un PUT rutinario no repara/descarta datos inválidos. Recuperación documental explícita por API/importación, con ETag/backup, según Fase 3. Sin retention automática de copias; revisar almacenamiento.

## Layout y ciclo de vida

Auto/manual reutilizan las cinco variantes de Fase 3 y las preferencias existentes. LayoutRenderer valida posiciones, mínimos, IDs completos, límites y solapamiento. Si falta variante/posición, hay overlap, mínimo insuficiente o poco ancho real, **apila todos los widgets en orden de declaración**, sin copiar/modificar JSON y con aviso STACK SEGURO. No superpone ni oculta módulos para forzar el layout. La altura mínima en píxeles y el contenido expanden las filas; el main mantiene scroll vertical. No hay drag-and-drop.

WidgetHost carga un snapshot coherente, rechaza respuestas de otro scope y usa generaciones para ignorar resultados tardíos de pantallas ocultas. Monta cada tarjeta en try/catch y libera listeners/disposers propios al cambiar pantalla/salir. Resize solo cambia geometría, no remonta ni llama acciones. No hay timers nuevos. Una operación ya enviada puede terminar sobre su **scope capturado**, aunque se navegue; nunca se redirige al widget de otra nave.

`mfd-widgets.css` es aditivo y limitado a MFD: colores de temas, bordes técnicos, controles ≥44 px, selección/edición numérica, transiciones 140–180 ms y reduced-motion. No se modificó `styles.css`, `themes.css`, iconos ni estructura DECK fuera de las adiciones MFD históricas.

## API

| Método y ruta | Propósito |
| --- | --- |
| GET `/api/mfd/widget-types` | Metadatos explícitos del registro |
| GET `/api/mfd/profiles/{p}/screens/{s}/runtime` | Pantalla, widgets resueltos, datos/errores por tarjeta y revisión coherente |
| GET `/api/mfd/profiles/{p}/screens/{s}/widgets/{w}/data` | Dato del scope, definición y revisión; no crea archivos |
| PUT misma ruta `/data` | `{value}`; checklist también `{value, reset, confirmed}`; If-Match obligatorio |
| POST `/api/commands` (existente) | `{profile_id, button_id, test_mode}` → único ActionService |
| POST `/api/actions/cancel` (existente) | Parada compartida aprobada de Fase 1A |
| Rutas de documentos/layouts y backup (existentes) | Validación, persistencia e import/export v2 |

Datos manuales inválidos: 422; scope inexistente: 404; fallo backup/almacenamiento: 503. Un runtime puede responder 200 con error en una tarjeta y vecinos válidos. Escrituras MFD conservan protección de Origin, límites de 2 MB y revisiones; no se amplió CORS. Solo LAN confiable, un proceso/worker, sin túneles/puertos públicos. No editar archivos con herramientas externas durante guardados.

## Demo sin modificar configuración personal

`examples/mfd-widgets.json`: Default, Prospector y Vulture; cada uno con Overview (los tres widgets) y Operations Log (otro valor manual). Cinco layouts por pantalla. Referencias válidas contra el catálogo sintético DECK; un botón deshabilitado demuestra ese estado. En un catálogo personal con otros IDs, las referencias faltantes aparecen deshabilitadas, sin reemplazo.

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --port 18765
```

Abrir `http://127.0.0.1:18765`, elegir MFD. Esta demo copia solo fixtures/ejemplo a TEMP, bloquea config personal, teclado/OBS nativos y red saliente. **Siempre TEST**, incluso si un request pide live; no hay opción de desactivar las barreras. Datos se pierden al cerrar el preview, no afectan la app normal.

Para uso real **posterior y voluntario**, exporta primero tu configuración desde DECK, revisa tus IDs, incorpora las definiciones/layouts deseados a tu documento MFD existente mediante GET/POST validate/PUT con revisión, sin borrar pantallas/registros previos. No reemplaces los cuatro archivos por la demo ni importes datos sintéticos sobre datos personales. Recarga MFD en cada dispositivo. En servidor normal, editor cerrado y TEST desactivado, una pulsación explícita puede ejecutar los controles configurados. Esto no se realizó durante esta fase y no equivale a verificar controles dentro del juego.

## Fuera de alcance

Editor visual MFD, drag-and-drop, radar, telemetría, fórmulas, instrumentos ficticios, sincronización/estado de conexión en vivo, frameworks, cambios de scripts Windows, publicación y merge. Propuesta de Fase 5 en el informe, no implementada.
