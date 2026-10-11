# Fase 5 — Pruebas y checklist

Los resultados exactos están en [phase-5-results.md](phase-5-results.md). Las pruebas físicas permanecen separadas de automatización/viewport de navegador.

## Reproducción aislada

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --port 18765
```

Ejecutar el segundo después de terminar el primero. Si ese puerto ya está ocupado, cerrar solo tu preview o elegir otro puerto libre; no iniciar dos procesos sobre la misma configuración. Preview copia fixtures/ejemplos a TEMP, fuerza TEST, bloquea salida nativa/OBS/red saliente y no puede leer/escribir `config/` personal. No usar `start-test.bat` para pruebas destructivas: bloquea acciones, pero su editor sí escribe configuración personal.

Abrir `http://127.0.0.1:18765/__preview__/contracts`: esperado **155 PASSED / 0 FAILED** (20 core +22 Dual Mode +20 persistencia/vista +44 widgets +49 diseñador). No inicializa app.js ni usa APIs reales: módulos nativos y dobles inertes. Las rutas de runner solo existen en preview. En `http://127.0.0.1:18765/`, seleccionar MFD → DESIGN MFD. Detener con Ctrl+C; el cierre forzado puede dejar TEMP residual sin datos personales.

## Automatizado

- Suite histórica íntegra; barreras de archivo personal, I/O externo y configuración TEMP intactas.
- Pantallas: alta, renombrado, duplicación, orden, inicial y baja.
- Widgets: catálogo explícito, props, tipo confirmado, duplicación sin datos, baja y controles táctiles.
- Geometría: cinco variantes, mínimos, superposición, límites, fracciones rechazadas, reparación, cancelación de gesto.
- Seguridad: preview local de hotkey/macro/OBS y valores; cero llamadas a transporte de comandos/datos; selección/montaje inertes.
- Conflictos: revisión global/numérica, validación→PUT con estado cambiado, dos clientes simultáneos, borrador retenido y revisión original.
- Datos: progreso por IDs, pasos nuevos false, datos archivados, otros perfiles intactos, unidades/límites/tipo sin conversión.
- Persistencia: backup previo, fallo de backup, fallo de segunda escritura y rollback, límites de archivo histórico, export/import y recuperación de datos.
- DECK: hashes de CSS/temas/markup histórico, imports locales sin ciclos, contratos de acciones y Windows existentes sin alteración.

## Checklist en preview — ejecutado parcialmente

La matriz exacta de controles probados se registra en el informe. Para repetir y ampliar:

- [ ] Runner nativo 155/0; consola sin BOOT ERROR/imports 404.
- [ ] Crear pantalla vacía, nombre/descripcion/orden e inicial; agregar los tres tipos y guardar.
- [ ] Action Group: buscar por nombre, elegir referencias, quitar una; advertencias por deshabilitado/inexistente, nunca sustituir.
- [ ] Checklist: editar/reordenar textos conserva IDs/progreso; quitar paso exige confirmación antes de archivar al guardar.
- [ ] Manual: nombre, unidad, precisión, límites y presentación. Valores incompatibles no se convierten.
- [ ] Duplicar pantalla/widget no copia datos; eliminar cancelado no cambia borrador, confirmado sigue sin escribir hasta Guardar.
- [ ] En cinco variantes, mover/redimensionar y verificar que las otras no cambian. Coordenadas inválidas rechazadas, UBICACIÓN SEGURA corrige sin autosave.
- [ ] Mouse: asas, snap, guía, feedback inválido, release válido y cancelación. Touch: flechas/dimensiones/± sin captura del gesto de scroll.
- [ ] Preview: hotkey/macro/OBS muestra SIMULADO y datos SIMULADO; no aparecen escrituras ni llamadas de comandos en la red del navegador.
- [ ] Guardar crea backup y sale de dirty; abrir en otro cliente tras guardar ve datos actuales.
- [ ] Dos borradores: guardar A, B recibe conflicto; REVISAR ACTUAL no cambia B, RECUPERAR GUARDADO necesita descarte explícito.
- [ ] Cambiar 20 veces DECK/MFD y volver al diseñador conserva el borrador. Cerrar editor permite runtime normal y no inicia/detiene AFK.
- [ ] Cabina permite DECK/MFD/editor y temas mantienen textos legibles. No cambiar colores personalizados DECK.
- [ ] 390×844, 844×390, 768×1024, 1024×768 y 1280×900: página sin desborde horizontal, scroll interno canvas/preview accesible, sin superposición de controles.
- [ ] Recuperar desde backup completo v2, solo en preview, recupera valores/progreso/definiciones. No probar rollback manual de disco contra JSON personal.

## Pruebas físicas pendientes

Tras cerrar preview loopback, para revisión en LAN confiable:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --host 0.0.0.0 --port 18765
```

Celular/tablet: `http://IP_DEL_PC:18765`. Permitir Firewall solo en red privada, sin redirección pública, DMZ ni túneles. Sigue TEST y TEMP.

- [ ] Android Chrome y Safari iPhone/iPad: teclado virtual, zoom, orientación, scroll inercial, inputs de número/selección, pointer events.
- [ ] Dos dispositivos físicos simultáneos: navegación independiente, mismo backend y conflicto conservador. No se promete actualización en vivo.
- [ ] Fullscreen/cabina/acceso de inicio, suspender/reactivar móvil sin perder accesibilidad al editor.
- [ ] Rendimiento con perfiles grandes y muchas pantallas/widgets; consumo de memoria tras ciclos largos.
- [ ] Scripts install/start/update/acceso directo Windows y permisos privados de Firewall. No se ejecutaron/modificaron en Fase 5.
- [ ] Verificación voluntaria de hotkeys/macros/OBS reales tras respaldo: fuera del editor. No se realizaron estas acciones durante desarrollo.

No certificar hardware real, todos los navegadores, latencia LAN o funcionalidades del juego por tener la suite verde.
