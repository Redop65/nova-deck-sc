# Fase 0 — Línea base protegida de NOVA DECK // SC

Fecha: 10 de octubre de 2026. Alcance: protección, pruebas y documentación; no implementación Dual Mode.

## 1. Estado del repositorio

- Punto de partida: commit `1153abe` (`Add random AFK interval ranges`).
- Rama anterior: `codex/afk-random-range`; su upstream figuraba eliminado.
- Rama de preparación creada: `codex/dual-mode-phase-0`, desde el mismo commit.
- Al comenzar había un único archivo versionado modificado: `config/buttons.json` (371 líneas añadidas, 258 eliminadas). Es una personalización previa del usuario, no un cambio de esta fase.
- La personalización se conservó en el árbol de trabajo y se respaldó antes de las pruebas. No se hicieron reset, checkout de archivos, stash, migración, commit, push ni release.
- Los nuevos cambios de esta fase afectan únicamente pruebas, fixtures, `pytest.ini`, README y documentación. No hay cambios en `app/`, `frontend/`, los íconos ni los scripts de instalación/ejecución.

El Git diff de `buttons.json` seguirá apareciendo al revisar esta rama: no incluirlo por accidente en un futuro commit técnico. Revisar explícitamente los archivos a confirmar; evitar `git add .`.

## 2. Protección de la configuración local

Se crearon copias **byte a byte**, no exportaciones normalizadas:

```text
config/backups/phase0-20261010/
├── buttons.json
├── settings.json
└── manifest.json
```

El manifiesto registra SHA-256 de los dos archivos de configuración, ocho módulos del backend, cinco archivos del frontend y cinco scripts Windows. Permite comprobar modificaciones accidentales sin mostrar las configuraciones ni credenciales. La carpeta completa está ignorada por Git y no se sirve mediante HTTP.

`settings.json` y sus copias pueden contener la contraseña OBS. Mantener este respaldo privado en el PC; no subirlo a GitHub, adjuntarlo a issues ni copiarlo a `assets/`. El backup descargable normal de la app sigue omitiendo la contraseña.

Inventario local realizado sin publicar valores sensibles:

| Perfil | Páginas | Botones | Macros | Botones OBS |
|---|---:|---:|---:|---:|
| Default | 6 | 28 | 1 | 4 |
| Prospector | 2 | 9 | 0 | 0 |
| Vulture | 2 | 9 | 0 | 0 |

Los perfiles, pasos de macros, pausas, colores, rutas de íconos, configuración OBS, rango AFK y tema por defecto están dentro de los dos archivos respaldados. Los íconos y las definiciones CSS permanecen en sus archivos originales, sin cambios.

### Preferencias del navegador

Estas preferencias **no están en los JSON del servidor**:

| Clave localStorage | Contenido |
|---|---|
| `nova-deck-profile` | Perfil del navegador |
| `nova-deck-test` | Preferencia TEST MODE |
| `nova-deck-cockpit` | Modo cabina |
| `nova-deck-theme` | Tema elegido |

Se preservaron las claves y el código que las utiliza. Las pruebas no abren ni borran almacenamiento del navegador. No se afirma haber respaldado sus valores: permanecen en cada navegador y origen. Cambiar IP, puerto o navegador puede dar lugar a otro almacenamiento. Dos pestañas del mismo navegador/origen comparten localStorage; dos dispositivos no.

### Comprobación o restauración manual

Desde PowerShell, en la raíz del proyecto, este control es de solo lectura y se realiza **fuera de pytest**:

```powershell
$backup = 'config/backups/phase0-20261010'
$manifest = Get-Content "$backup/manifest.json" -Raw | ConvertFrom-Json
$manifest.files | ForEach-Object {
    $actual = (Get-FileHash -LiteralPath $_.path -Algorithm SHA256).Hash.ToLowerInvariant()
    [pscustomobject]@{ Archivo = $_.path; Coincide = ($actual -eq $_.sha256) }
}
```

Los hashes del manifiesto son locales: después de un checkout con conversión CRLF/LF, un hash de bytes puede variar aunque el contenido de texto sea equivalente. El contrato visual versionado usa texto UTF-8 con saltos normalizados para funcionar en otros checkouts.

Si fuera necesario restaurar: detener el servidor, conservar una copia adicional de la configuración actual y copiar explícitamente el archivo elegido desde esta carpeta hacia `config/`. La restauración es una decisión manual y sobrescribe ese archivo; ninguna prueba ni script de Fase 0 la ejecuta automáticamente. Nunca restaurar toda la carpeta mediante un reset de Git.

## 3. Arquitectura actual verificada

| Componente | Responsabilidad y dependencia |
|---|---|
| `app/main.py` | Una app FastAPI, rutas HTTP, archivos estáticos y ensamblado de servicios en `app.state`. Tiene `create_app()` y una app global construida al importar. |
| `app/config.py` | Catálogo de perfiles/páginas/botones, normalización legacy, diagnóstico y CRUD. Caché por mtime; `RLock` para mutaciones de una instancia. |
| `app/models.py` | Modelos Pydantic para comandos, editor, macros y acciones OBS. |
| `app/keyboard.py` | Parser de combinaciones e inyección Windows/pynput. Hotkeys y macros comparten un lock; las pausas mantienen ese lock. |
| `app/obs.py` | Cliente opcional OBS WebSocket, validación y errores sanitizados. Lee sus settings por acción. |
| `app/afk.py` | Un controlador por app/proceso, hilo en el PC y planificación aleatoria. No depende de que la pantalla móvil siga encendida. |
| `app/settings.py` | Debug, nivel de log, tema por defecto y rango AFK; compatibilidad con intervalo AFK anterior. |
| `app/backup.py` | Exportación/importación v1, validación, copia local con secretos y rollback ante fallos de escritura. No incorpora los archivos de íconos, solo referencias. |
| `frontend/index.html` | Estructura DECK, editor, cabina y controles secundarios. |
| `frontend/assets/app.js` | Estado local de perfil/página, renderizado, editor, temas, preferencias y llamadas HTTP. JavaScript sin framework. |
| `frontend/assets/styles.css`, `themes.css` | Responsive, microanimaciones, cinco temas y variables visuales. |
| `assets/icons/`, manifest | Íconos locales y acceso directo móvil. |
| Scripts Windows | Instalación, actualización de entorno, ejecución y acceso directo; sin modificación en esta fase. |

No hay React, build de Node, almacén de telemetría SC ni bus WebSocket de la app. OBS usa su propio WebSocket. El estado de conexión en vivo solicitado para una fase futura sigue pendiente.

## 4. Contratos de configuración y acciones

La configuración actual usa `profiles` como lista; cada perfil contiene `id`, `name` y `pages`; cada página tiene `id`, `name`, `buttons`. El cargador también acepta `pages` legacy y perfiles/páginas como objetos, normalizándolos en memoria. Fase 0 no reescribe ni migra ningún archivo real.

Los nombres de campos efectivos son `name`, `keys`, `type`, `macro`, `obsAction`, `sceneName`, `inputName`, `sourceName`, `visible`, `color`, `icon`, `disabled` y `hold_ms`. Los ejemplos históricos con `label`/`hotkey` no deben sustituir el esquema actual sin un adaptador explícito. Actualmente `color` es una de siete etiquetas de paleta, no un hexadecimal arbitrario.

Una macro es una lista de pasos con `keys`, `hold_ms` y `delay_after_ms`; máximo 20 pasos, 5.000 ms de pulsación por paso, 10.000 ms de pausa por paso y 60.000 ms en total. Los defaults ausentes se incorporan al guardar desde el editor; ello no cambia el significado de la acción.

### Dependencias que MFD debe respetar

| Identidad/dependencia | Contrato actual | Riesgo futuro |
|---|---|---|
| Perfil | `profile.id` único en catálogo | No usar nombre visible como clave. |
| Página | `page.id` único dentro del perfil | Pantallas MFD no deben confundirse con páginas DECK. |
| Botón/acción | `button.id` único **dentro del perfil**, no global | Referencia compartida = `(profile_id, button_id)`; no solo ID. |
| Comando | HTTP envía perfil + ID; servidor obtiene la definición | No permitir que un widget envíe una macro arbitraria que eluda validaciones. |
| Editor | Puede cambiar ID y mover un botón entre perfiles/páginas | Una futura referencia MFD puede quedar huérfana; advertir y actualizar o bloquear explícitamente. |
| Posición | Orden de la lista; actualización sin posición agrega al final | No deducir identidad por índice. |
| Macro | Pasos de teclas inline, no referencias a otros botones | Cambiar un botón no cambia otra macro automáticamente. |
| OBS | Nombres externos de escena, fuente y entrada | Son sensibles a configuración/nombre en OBS; error no debe romper DECK. |
| Ícono | Ruta local o símbolo; error de carga conserva texto | Backup lleva referencias, no el contenido gráfico. |
| AFK | Estado activo y modo capturado compartidos en servidor | No tratar AFK como preferencia privada de una pantalla. |

Los botones inválidos se aíslan/deshabilitan con diagnóstico; errores estructurales del catálogo se reportan por la API. No afirmar que un ACK demuestra que Star Citizen recibió la tecla: demuestra el procesamiento del comando, no telemetría de la nave.

## 5. Estado por dispositivo frente a estado compartido

La selección de perfil/página ya vive en el frontend; consultar otro perfil no cambia la selección de otros clientes. Se verificó con dos clientes HTTP y configuración sintética. Todavía no existe selector DECK/MFD.

Contrato aprobado para fases siguientes:

- **Local a cada navegador/dispositivo:** modo DECK/MFD, perfil, pantalla/página, tema, cabina y variante de layout. Un celular podrá mostrar DECK y una tablet MFD sin cambiarse entre sí.
- **Compartido en servidor:** catálogo editable, definiciones visuales guardadas, datos operacionales persistentes y servicios que actúan sobre el mismo PC/OBS. AFK sigue siendo un servicio compartido.
- **Persistencia visual:** configuración nueva y separada, versionada; no insertar widgets dentro de `buttons.json` en esta fase.
- **Conflictos:** requieren revisiones/ETag y precondiciones de escritura; el lock actual no detecta ediciones obsoletas.
- **Seguridad de simulación:** bloqueo global del servidor superior a preferencias de navegador, y dobles obligatorios en pruebas. No enviar acciones durante renderizado, selección de perfil, preview o edición.
- **Datos MFD:** toda lectura llevará origen `real`, `manual`, `estimated` o `simulated`, fuente y antigüedad. Sin datos reales disponibles se mostrará “sin datos”, no valores inventados.

Estos son contratos de diseño, no funcionalidades implementadas. Ver los defectos actuales y las puertas de aceptación en `phase-0-results.md` y `phase-1-plan.md`.
