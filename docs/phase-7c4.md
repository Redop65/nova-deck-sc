# Cabina Reclaimer · Fase 7C.4

**Reclaimer // Cabina** añade cuatro pantallas MFD editables a un perfil que ya existe. No necesitas un perfil llamado Reclaimer. Si solo quieres probar, usa la demo temporal. No confundas esta opción con **Reclaimer // Ship Operations**, la plantilla de tres pantallas manuales de 6A que también permite crear un perfil.

## Probar sin tocar tu configuración

En PowerShell, desde la raíz del proyecto, con las [dependencias opcionales](phase-7c1.md):

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --telemetry-demo --port 18766
```

Abre [la demo local](http://127.0.0.1:18766/) desde el PC. Usa el perfil **Default** y sigue los pasos de abajo. Con **TEST LOCK** las salidas están bloqueadas. Los instrumentos de la demo muestran datos ficticios. Ctrl+C cierra el servidor y descarta los archivos temporales. Para probar sin el simulador, omite `--telemetry-demo`.

## Incorporar la cabina

1. En **MFD → DESIGN MFD**, guarda primero cualquier borrador que quieras conservar. **SHIP TEMPLATES** trabaja con el diseño guardado y te pedirá autorización para descartar un borrador pendiente.
2. En **Plantilla de nave** elige **Reclaimer // Cabina**. Comprueba **Perfil destino de plantilla**. La selección de nave es manual, no se detecta desde el juego.
3. Si quieres, marca hasta 12 controles del propio perfil para Salvage. Sin selección no se añade ningún grupo de acciones. Solo se guardan referencias a botones existentes, no copias de teclas o macros. Fuera del editor y de TEST MODE, pulsar los controles vinculados puede ejecutar acciones reales.
4. Pulsa **PREVISUALIZAR PLANTILLA**. Cambia **Pantalla de plantilla** y **Variante de plantilla** para revisar los tamaños. La vista previa utiliza ejemplos simulados, sin comandos ni registros persistentes. Cambiar plantilla, destino o controles invalida la vista previa. **VOLVER AL DISEÑADOR** sale sin incorporar.
5. Pulsa **INCORPORAR PLANTILLA** y revisa perfil, pantallas y cantidad de controles. Confirmar guarda de inmediato, con backup previo. Si otro dispositivo guardó cambios, usa **RECARGAR CATÁLOGO**, revisa tus selecciones y previsualiza de nuevo.
6. De vuelta en el diseñador puedes mover, redimensionar o eliminar los widgets como en [7C.3](phase-7c3.md). Usa **GUARDAR DISEÑO** si haces ajustes. Pulsa **CERRAR EDITOR** y elige el perfil y la pantalla en **SCREEN**. Incorporar no cambia la navegación de los demás dispositivos.

## Puestos de la cabina

| Pantalla | Contenido | Procedencia |
|---|---|---|
| Puente | Vuelo, Nave y Navegación Quantum | Lector opcional de solo lectura |
| Sistemas | Ingeniería, Piloto y Diagnóstico | Mismo lector, sin conexiones adicionales |
| Salvage | Preparación, recuperación, objetivo y turno, RMC y Construction Materials en SCU; controles opcionales | Registros manuales y referencias DECK |
| Bodega | Procesado, estiba, cajas, SCU, descarga, destino y relevo | Registros manuales independientes |

La instalación no habilita el lector. Con el inicio normal sin telemetría, los instrumentos indican que faltan datos; las listas y los registros siguen disponibles. Para ver lecturas del juego, consulta la [guía de conexión](phase-7c2.md). El volumen a bordo **no se calcula** sumando lo recuperado: una parte puede no haberse envasado todavía. Marcar un paso no ejecuta ninguna maniobra.

## Guardado y compatibilidad

- Se necesitan cuatro lugares libres de las 100 pantallas por perfil. Se conserva la pantalla inicial si el perfil ya tenía pantallas. En un perfil vacío, Puente pasa a ser la inicial.
- Los diseños tienen cinco variantes independientes. En celular vertical se apilan; en celular horizontal y tablet vertical se colocan hasta dos por fila; en tablet horizontal y escritorio, hasta tres. Si falta ancho, el visor puede apilarlos para mantener la legibilidad.
- Si un identificador está ocupado, se numera el conjunto completo, por ejemplo **Reclaimer 2 // Puente**. Las copias no comparten registros. Para corregir una cabina instalada, edita sus pantallas en vez de incorporar otra copia.
- La cabina usa el formato MFD existente. La incorporación añade pantallas a `config/mfd.json`; no cambia `buttons.json`, `settings.json` ni `mfd-data.json`. Solo las ediciones operacionales posteriores guardan los registros manuales. No se guardan muestras de telemetría en la plantilla.
