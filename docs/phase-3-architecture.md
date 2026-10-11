# Fase 3 — Persistencia y configuración MFD

Fecha: 10 de octubre de 2026. Alcance: archivos, API y carga visual. Sin widgets, editor MFD, calculadoras, telemetría ni conexión en vivo.

## Arquitectura implementada

Una aplicación FastAPI, una instancia por configuración. `ActionService` y todos los ejecutores siguen iguales. MFD solo consulta/valida/guarda documentos; no contiene ni invoca un motor de acciones.

```text
app/
  persistence.py       locks + reemplazo atómico + journal recuperable
  backup.py            formato v2, compatibilidad v1, transacción hasta 4 archivos
  mfd/
    models.py          esquemas estrictos + referencias + geometría + procedencia
    service.py         lectura sin creación, validación, revisión, backup y guardado
    api.py             rutas locales MFD; límites de cuerpo y origen
frontend/assets/
  core/navigation.js   selección por dispositivo/pestaña, incluido layout manual
  core/mfd-layout.js   clasificación pura del espacio disponible
  views/mfd.js         catálogo asíncrono inyectado, estados vacío/error y reintento
  dual-mode.css        estilos exclusivamente de shell/MFD
config/
  buttons.json         intacto, conserva perfiles/páginas/acciones actuales
  settings.json        intacto, privado
  mfd.json             ejemplo vacío Default/Overview y cinco variantes
  mfd-data.json        registros locales, excluido de Git
  mfd-data.example.json ejemplo vacío distribuible
  backups/            copias privadas + journal, nunca servido por HTTP
```

Los archivos MFD se derivan de la carpeta de `buttons.json`, también con `--config`. La factoría `create_app` permite rutas explícitas `mfd_path` y `mfd_data_path` para entornos aislados. No se permiten destinos coincidentes con otro documento. No se leen/crean documentos MFD durante el arranque; el journal sí se recupera antes de servir.

## Documento de pantallas

Versión 1, revisión entera no negativa administrada por servidor. IDs de perfil: exactamente los del catálogo DECK; IDs de pantalla únicos **dentro de cada perfil**, de widget dentro de cada pantalla. No se utiliza el nombre comercial como identificador ni se copian acciones de otros perfiles.

Ejemplo no operacional:

```json
{
  "schemaVersion": 1,
  "revision": 0,
  "profiles": [{
    "id": "default",
    "screens": [{
      "id": "overview",
      "name": "Overview",
      "description": "Contenedor vacío; sin telemetría.",
      "widgets": [],
      "layouts": {
        "phone-portrait": {"columns": 4, "rows": 12, "items": []},
        "phone-landscape": {"columns": 12, "rows": 4, "items": []},
        "tablet-portrait": {"columns": 8, "rows": 12, "items": []},
        "tablet-landscape": {"columns": 12, "rows": 8, "items": []},
        "desktop": {"columns": 12, "rows": 12, "items": []}
      },
      "visual": {"accent": "theme", "grid": true, "density": "comfortable"}
    }]
  }]
}
```

`widgets` permite exclusivamente referencias `{ "id": "reserved", "kind": "future-placeholder" }`, sin código ni acciones ejecutables. Una posición futura es `{ "widgetId": "reserved", "x": 0, "y": 0, "width": 2, "height": 2 }`. Coordenadas desde cero, enteras; dimensiones positivas; la posición debe quedar dentro de la grilla (1–120 columnas/filas). La referencia debe existir y aparecer como máximo una vez en cada variante. No se aplica geometría visual de widgets en esta fase. Superposiciones entre referencias distintas aún no están prohibidas: resolver con la política del futuro editor.

Las variantes son opcionales; una ausente se anuncia como «layout sin definir». El endpoint por variante lee el documento bajo lock y modifica **solo esa clave**, preservando otras variantes/pantallas. El PUT completo usa revisión y validación para detectar borradores obsoletos; quien lo construye debe conservar los otros miembros.

Auto usa el viewport disponible del navegador: ancho ≥1200 y alto ≥650 → desktop; en otro caso, lado menor <600 → phone, si no → tablet; orientación según ancho/alto. No identifica hardware ni garantiza clasificación perfecta con zoom/teclado/barras del navegador. El selector manual corrige la clasificación sin escribir servidor; se conserva por pestaña/dispositivo en la clave existente de navegación.

## Documento operacional

El ejemplo distribuido no incluye registros. Estructura ilustrativa para un valor explícitamente **manual**, no lectura del juego:

```json
{
  "schemaVersion": 1,
  "revision": 0,
  "records": [{
    "id": "pilot-note",
    "profileId": "default",
    "screenId": "overview",
    "kind": "value",
    "source": "manual",
    "value": "Revisar checklist antes de iniciar",
    "units": null,
    "updatedAt": "2026-10-10T12:00:00Z",
    "provenance": "Introducido por el usuario"
  }]
}
```

Procedencias permitidas: manual, calculated, observed, simulated, unavailable. `unavailable` obliga `value: null`. `kind: "checklist"` guarda un objeto de booleanos por paso, sin ejecutar pasos ni automatizar operaciones. Fecha ISO 8601 con zona; unidades opcionales; procedencia descriptiva opcional. `screenId`/`widgetId` son opcionales, pero cuando existen deben referenciar el mismo perfil y una pantalla/widget declarado; widget requiere pantalla. No se puede eliminar una pantalla referenciada sin actualizar antes sus registros o importar un conjunto completo coherente.

El backend valida etiquetas y referencias, **no verifica que una afirmación `observed` sea verdadera**: actualmente todos los datos son introducidos por el cliente. No hay adquisición de datos ni cálculo automático. Un futuro widget deberá mostrar siempre su procedencia, fecha y disponibilidad.

## API local

| Método y ruta | Contrato |
| --- | --- |
| GET `/api/mfd/revision` | ETag actual incluso con MFD dañado; estados missing/ready/invalid y revisiones numéricas cuando son válidas |
| GET `/api/mfd/documents/{kind}` | Documento y estado; kind = mfd o mfd-data |
| POST `/api/mfd/documents/{kind}/validate` | Valida sin persistir, normaliza defaults, comprueba dependencias |
| PUT `/api/mfd/documents/{kind}` | Guarda documento completo con If-Match y revisión numérica vigente, incrementa revisión |
| GET `/api/mfd/profiles/{profile_id}/screens` | Pantallas solo de ese perfil; perfil existente sin pantallas → lista vacía |
| GET `/api/mfd/profiles/{profile_id}/screens/{screen_id}` | Una pantalla en ese perfil; desconocida → 404 |
| PUT `/api/mfd/profiles/{profile_id}/screens/{screen_id}/layouts/{variant}` | Guarda una variante con cuerpo Layout y If-Match, sin borrar otras |

Respuestas de lectura: `ok`, payload, `revision` opaca y `ETag`, `Cache-Control: no-store`. Documento interno: `revision` numérica; **no confundir** con `revision` de la envoltura HTTP. Guardado exitoso devuelve `document`, nueva `revision` opaca y nombre de `local_backup` (no una ruta descargable).

Errores: 422 para JSON/esquema/referencias inválidos; 413 para cuerpo MFD >2 MB; 403 para Origin distinto de la URL del servidor; 404 para perfil/pantalla/variante de ruta desconocidos (variante de layout inválida: 422); 428 sin If-Match; 412 si revisión obsoleta o numérica distinta; 503 ante backup/escritura/recuperación fallidos. Un archivo ilegible/dañado no se reemplaza en GET. Documentos de esquema futuro se rechazan, no se migran automáticamente.

Las nuevas rutas de validación/guardado limitan el cuerpo durante la lectura y rechazan Origin cruzado. Solicitudes sin Origin de herramientas locales se permiten: no es autenticación. No se habilita CORS. La API DECK mantiene rutas y contratos anteriores; no se amplía su política de origen en esta fase. Su importador también devuelve error claro ante desbordamiento de profundidad del decodificador JSON.

Secuencia reproducible desde herramientas API: leer documento/revisión → editar borrador → validar → PUT con ETag visto y revisión numérica original → conservar ETag nuevo. Nunca reemplazar automáticamente el ETag del borrador con el más reciente para forzar guardado. Un conflicto no se reintenta ni mezcla silenciosamente.

## Persistencia, recuperación y backups

`ConfigurationStore` coordina buttons/settings/mfd/mfd-data con los locks por carpeta existentes. ETag HMAC sobre bytes de los cuatro, incluido marcador de ausencia; detecta cambios externos aun conservando mtime. Es una revisión conservadora compartida: cambiar datos MFD puede producir conflicto en un borrador DECK. Navegación local no cambia revisión ni datos. Un servidor/worker por conjunto; locks no coordinan otros procesos/editores externos.

Guardado: validar → comparar revisión → copia privada con nombre único y sin reemplazo → preparar journal → temporal hermano + flush/fsync + reemplazo atómico → retirar journal → confirmar. Importación puede incluir los cuatro archivos; si falla, se restauran bytes anteriores de todos, incluso ausencia. Se conserva la identidad del journal de Fase 1A, recuperando imports antiguos de dos archivos. Recuperación comprueba **todos** los hashes antes de revertir: una edición externa bloquea recuperación, no se sobrescribe.

Backups descargables versión 2 (`nova-deck-backup`) conservan buttons/settings/icon_references/secrets y agregan `configuration.mfd`, `configuration["mfd-data"]`, `schema_versions`. Miembros MFD ausentes se omiten, nunca representan orden de borrar. Se aceptan v1 y buttons legacy; sus miembros MFD se preservan byte por byte. Si el manifiesto de versiones existe en v2, debe coincidir exactamente con los documentos incluidos. Todos los miembros entrantes se validan antes de reemplazar; referencias MFD se comprueban contra perfiles entrantes. Importar asigna una nueva revisión numérica a cada documento restaurado, no rebobina historial.

Límites: MFD individual 2 MB, tanto al recibir como después de normalizar/incrementar revisión. Backup completo v2: 8 MB, con lectura HTTP limitada durante el stream y el mismo límite al exportar, para que el descargable pueda reimportarse. v1/legacy/no reconocido mantienen el límite anterior de 2 MB. No se admite un formato falso v2 para saltar validación: luego debe validar cada documento. Las copias privadas de recuperación no son descargables y no están limitadas a 8 MB.

Contraseña OBS se excluye del descargable; una importación sin contraseña incluida conserva la local. Las copias de seguridad privadas sí pueden contenerla, como antes. Ante MFD inválido, copias **locales** conservan bytes exactos en `private_recovery` (base64, no cifrado) para que DECK pueda seguir editándose. Ese campo no se exporta por HTTP ni se restaura automáticamente como configuración válida. El descargable se rechaza hasta corregir MFD, evitando exportaciones parciales engañosas.

Con archivo corrupto: obtener ETag por `/api/mfd/revision`; reemplazo explícito de documento validado con revisión 0 y respaldo del original. Si ambos MFD están dañados o hay dependencias inconsistentes, importar un backup v2 completo válido. No borrar un journal para desbloquear por la fuerza; detener servidor, conservar backups y resolver almacenamiento/ediciones externas primero.

Datos operacionales locales están en `.gitignore`; la plantilla vacía está versionada. `mfd.json` está versionado como ejemplo: revisa cambios personales antes de publicar cualquier commit. Los backups solo contienen **referencias** a íconos, no archivos de imagen ni preferencias locales de navegación.
