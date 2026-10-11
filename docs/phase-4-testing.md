# Fase 4 — Pruebas y validación física

Resultados exactos en [phase-4-results.md](phase-4-results.md). Lo automatizado no certifica Android/iOS ni Star Citizen/OBS reales. No reproducir corrupción/fallos de disco en archivos personales.

## Pruebas automatizadas

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider
```

Harness de Fase 0 intacto: impide acceso a config personal, writes fuera de TEMP, salida nativa, red externa y subprocess. Fakes solo para casos explícitos de despacho live; jamás desactivar barreras. Suite nueva `tests/test_mfd_widgets.py`, suite histórica completa y hashes visuales DECK.

Contratos JS con dobles inertes (sin app.js ni API reales):

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --port 18765
```

Una vez terminado pytest, abrir `http://127.0.0.1:18765/__preview__/contracts`. Runner ES nativo esperado **106 PASSED / 0 FAILED**: 20 core +22 shell +20 persistencia/vista MFD +44 widgets. Las rutas de runner no existen en producción. El runner debe ejecutarse en el navegador para certificar allí los imports ES; evaluación inerte en un runtime JS no equivale a certificación de render nativo.

Demo en `http://127.0.0.1:18765`. Siempre TEST, cuatro documentos sintéticos TEMP, sin configurar ni abrir juego/OBS. Ctrl+C cierra; un cierre forzado puede dejar TEMP residual, sin datos personales. No iniciar otro proceso en el mismo puerto/configuración. No usar `start-test.bat` como prueba de archivos aislados: bloquea acciones pero su editor escribe configuración personal.

## Checklist en navegador — pendiente de ejecución visual

Registrar navegador/versión, viewport y resultado:

- [ ] Sin BOOT ERROR, consola sin imports 404/MIME incorrecto; runner 106/0.
- [ ] MFD Default/Overview contiene acciones, checklist y valor SCU. Test badge y aviso de no telemetría legibles.
- [ ] Una pulsación de hotkey/macro/OBS devuelve SIMULADO; segunda pulsación rápida no duplica. Botón deshabilitado no ejecuta.
- [ ] Marcar/desmarcar no guarda ni emite comandos. GUARDAR guarda, muestra fecha/procedencia. REINICIAR cancelado no cambia nada; confirmado desmarca y guarda.
- [ ] SCU acepta `12,5`; rechaza vacío, fórmulas, negativos, más de dos decimales y mayor que 10000. Valor ausente no aparece como cero.
- [ ] Tras guardar un widget, el borrador antiguo del vecino provoca conflicto; se conserva. RECARGAR DATOS cancelado conserva borrador; aceptado carga estado actual antes de nuevo guardado.
- [ ] Operations Log conserva dato distinto de Overview aunque use ID `scu`. Prospector/Vulture mantienen datos propios.
- [ ] Guardar antes de cambiar pantalla/RELOAD MFD; los borradores no guardados de widgets se descartan al desmontar.
- [ ] 20 cambios DECK/MFD, pantallas/perfiles y layouts: sin listeners duplicados, sin teclas por navegación, sin detener/reiniciar AFK.
- [ ] Editor DECK abierto → MFD → pulsar acción: SIMULADO aunque TEST estuviera desactivado. Volver a DECK conserva formulario.
- [ ] Temas existentes aplican a MFD, DECK y sus colores personalizados se ven iguales. Cabina permite regresar a DECK.
- [ ] Tamaños 390×844, 844×390, 768×1024, 1024×768, 1440×900: sin superposición, scroll accesible, botones/input legibles; teclado virtual no tapa permanentemente GUARDAR.
- [ ] Layout manual y rotación mantienen widgets/datos, no ejecutan comandos. Variante ausente/inviable indica STACK SEGURO, no oculta tarjetas.
- [ ] Dos pestañas/dispositivos mantienen navegación propia. Leer ambas antes de guardar: primero éxito, segundo conflicto, sin sobrescritura. La recarga trae datos compartidos; no se promete actualización en vivo.
- [ ] Export/import v2 solo contra preview: roundtrip de widgets/datos; claves OBS ocultas; un backup inválido no reemplaza archivos.

## Celular/tablet y Windows — pendiente, separado de simulación

Después de cerrar preview loopback:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --host 0.0.0.0 --port 18765
```

Misma LAN confiable, `http://IP_DEL_PC:18765`. Firewall solo redes privadas; no abrir puertos públicos, DMZ ni túneles. Todo sigue sintético y TEST.

- [ ] Android Chrome y Safari iPhone/iPad: gestos, vertical/horizontal, teclado decimal, scroll inercial y módulos ES.
- [ ] Tablet y segundo monitor: layout automático/manual, letras largas, carga de todos los controles.
- [ ] Pantalla completa, cabina, acceso de inicio y suspensión/reactivación; comprobar recarga explícita, no conexión en vivo.
- [ ] Scripts existentes install/start/update y acceso directo: doble clic y mensajes Windows. No fueron modificados ni ejecutados en esta fase.
- [ ] Tras respaldo y configuración voluntaria real: hotkeys/hold/macro/OBS dentro de juego y OBS. Confirmar foco, permisos y controles locales. No se ejecutaron teclas ni OBS reales durante el desarrollo.

## Límites de la validación

CSS/layout tienen contratos geométricos y barreras DECK, pero requieren revisión visual real. No se ha certificado navegador nativo, capturas responsive ni hardware físico en esta Fase 4; el acceso automatizado a navegador quedó bloqueado por política previamente y no se intentó eludirlo. No convertir una prueba pendiente en «aprobada» por tener pytest/JS verdes.
