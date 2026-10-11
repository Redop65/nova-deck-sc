# Fase 3 — Pruebas aisladas y checklist manual

Este checklist no certifica equipos físicos. No usar configuración real para pruebas de importación/corrupción. `start-test.bat` bloquea salida, pero **usa configuración personal**; utilizar el preview de abajo.

## Automatizado

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider
```

`tests/conftest.py` bloquea el acceso a config real, salida nativa de teclado/OBS, red externa y escrituras fuera de TEMP, desde antes de importar app.main. El factory comprueba también las rutas MFD. No desactivar las barreras para conseguir un resultado aprobado.

Los contratos JS son módulos nativos y dobles inertes, sin `app.js` ni llamadas API. Ejecutar después de que termine pytest:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --port 18765
```

Abrir `http://127.0.0.1:18765/__preview__/contracts`: esperado **62 PASSED / 0 FAILED** (20 core +22 Dual Mode +20 MFD). Los runners no existen en el servidor normal. El preview copia cuatro fixtures sintéticos a TEMP; nunca copia config real y bloquea salidas nativas/conexiones. Una sola instancia; detener con Ctrl+C. Un cierre forzado puede dejar TEMP residual, sin datos personales.

## Checklist de interfaz — pendiente salvo lo indicado en el informe

Registrar navegador/versión, orientación/tamaño y resultado, sin asumir que un tamaño de ventana certifica un teléfono:

- [ ] En preview, DECK muestra TEST LOCK, conserva páginas, botones, íconos, editor, temas y cabina; ningún BOOT ERROR.
- [ ] Cambiar DECK/MFD 20 veces sin recargar; recuperar página DECK y pantalla MFD; no se ejecutan comandos por navegación.
- [ ] MFD Default presenta Overview y Operations **en el fixture del preview**. Producción incluye solo Default/Overview inicialmente.
- [ ] Vulture y Prospector sin MFD muestran vacío y selector SCREEN deshabilitado; nunca heredan pantalla de Default.
- [ ] Cambiar pantalla, layout manual y recargar: preferencias restauradas; no se guarda/reemplaza configuración en servidor por elegir layout.
- [ ] Auto: probar 390×844, 844×390, 768×1024, 1024×768 y 1440×900. Comprobar controles táctiles y ausencia de overflow horizontal, scroll en horizontal corto y retorno a DECK.
- [ ] Si una pantalla no define la variante elegida, anuncia «layout sin definir», sin copiar otra.
- [ ] Activar cabina y cambiar de modo/perfil/pantalla/layout; selector DECK siempre accesible. EXIT CABIN recupera controles.
- [ ] Tema cambiado en DECK se refleja en MFD; colores personalizados DECK permanecen iguales.
- [ ] Editor DECK con borrador sin guardar → MFD → DECK conserva borrador y no envía acciones.
- [ ] Solo en preview: hotkey, hold Quantum, macro con pausa y botón OBS devuelven SIMULATED una vez por toque; no abrir juego/OBS ni enviar salidas reales.
- [ ] AFK simulado continúa al navegar y guardar configuración MFD; detener explícitamente desde DECK al terminar.
- [ ] Dos pestañas: A DECK/Default/Combat, B MFD/Default/Operations; perfiles/páginas/modos/layouts independientes al recargar.
- [ ] Dos dispositivos: celular en DECK, tablet en MFD; cambiar uno no navega el otro. No hay sincronización en vivo de configuración.

## Validación API — solo contra preview TEMP

En `/docs`, o una herramienta HTTP local, guardar primero el ETag actual de `/api/mfd/revision`. No usar `If-Match: *`.

- [ ] Leer documentos y pantallas; POST validate no modifica archivo ni incrementa revisión.
- [ ] PUT documento con ETag y revisión numérica vistos; respuesta con revisión incrementada y copia local.
- [ ] Dos clientes leen la misma revisión: primer PUT éxito, segundo 412; comparar borradores, no sobrescribir automáticamente.
- [ ] PUT de una variante preserva las otras cuatro, las otras pantallas y los registros operacionales.
- [ ] JSON mal formado/esquema futuro/perfil desconocido/widget huérfano/grilla inválida: error claro y documentos anteriores intactos.
- [ ] Exportar v2 e importar: incluye MFD/layouts/datos, sin password OBS; revisión nueva, no rebobinada.
- [ ] Importar v1 sin miembros MFD: los conserva exactamente. Si cambian IDs DECK, MFD puede requerir ajuste explícito; no se renombra en silencio.
- [ ] Backup con un documento inválido: ninguno de los cuatro se reemplaza.

Corrupción, fallos de disco, rollback y journales se prueban automáticamente en TEMP, **no reproducir en config personal**. Para una comprobación manual destructiva adicional, utilizar otro directorio temporal explícito y conservar snapshots antes; no manipular los backups de Fase 0.

## Celular/tablet físicos y Windows — no ejecutado en esta fase

Después de detener el preview loopback:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --host 0.0.0.0 --port 18765
```

Abrir `http://IP_DEL_PC:18765` en la misma LAN confiable. Firewall solo en redes privadas; no túneles, DMZ ni puertos públicos.

- [ ] Chrome Android y Safari iPhone/iPad reales: módulos ES, selectores, vertical/horizontal, gestos y recarga.
- [ ] Segundo monitor y tablet: legibilidad, layout manual, navegación independiente.
- [ ] Suspensión/reactivación y cambio de barras/teclado del navegador: no certificar reconexión en vivo (no implementada).
- [ ] Pantalla completa, acceso de inicio, modo cabina y scroll inercial: comprobar en hardware real.
- [ ] Scripts Windows con doble clic y Firewall: revisión voluntaria del usuario, separados del entorno automático.

Resultados/limitaciones exactos en [phase-3-results.md](phase-3-results.md). No avanzar a widgets/editor sin autorización.
