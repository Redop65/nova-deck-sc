# Fase 6A — Pruebas aisladas y checklist físico

La validación física de Fase 5 no fue entregada. El usuario autorizó continuar Fase 6A con ella pendiente. Ningún viewport de escritorio, contrato automatizado o captura se presenta como aprobación de hardware móvil.

## Regresión automatizada

Desde la raíz del proyecto y con requirements-dev instalados:

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider
```

El harness bloquea config real, salida nativa, red/OBS y utiliza TEMP. No iniciar Star Citizen/OBS ni utilizar configuraciones personales para estos tests. Conserva las suites históricas completas.

Contratos JS inertes y demo segura, en otro proceso:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --port 18766
```

Abre `http://127.0.0.1:18766/__preview__/contracts`: debe mostrar **181 PASSED / 0 FAILED**. No importa app.js ni llama APIs: dobles DOM/transportes/memoria. La URL de contratos solo existe en preview. Para demo usa `http://127.0.0.1:18766`; todas sus escrituras están en TEMP, TEST forzado y salida teclado/OBS/red saliente bloqueada.

## Flujos reproducibles en la demo

- [ ] MFD → DESIGN MFD → SHIP TEMPLATES. Abrir/cancelar sin instalar; no aparece perfil nuevo.
- [ ] Seleccionar + Crear Reclaimer y el perfil origen; revisar aviso de copia completa, controles válidos, excluidos/deshabilitados y límite de 12.
- [ ] Previsualizar tres pantallas/cinco variantes, ejecutar un control y guardar observación de preview: SIMULADO, sin salida real ni datos persistidos.
- [ ] Cambiar destino/controles: INCORPORAR se deshabilita hasta otro preview.
- [ ] Cancelar confirmación de incorporación: no guardado. Confirmar en TEMP: mensaje PLANTILLA INCORPORADA y nombre de backup previo.
- [ ] Cerrar diseñador: selección MFD previa no cambia; Reclaimer está disponible en su catálogo. Seleccionarlo explícitamente; SCREEN lista Bridge, Salvage y Cargo.
- [ ] Guardar referencia/observaciones, SCU y contenedores. Verificar MANUAL/fecha, coma decimal, rechazo de fórmula/negativos/fracciones de contenedores/texto largo. Recargar y comprobar persistencia.
- [ ] Marcar pasos, guardar, salir/volver: progreso asociado a IDs; marcar no ejecuta comandos. Reiniciar requiere confirmación.
- [ ] Incorporar otra vez sobre el mismo perfil: pantallas adicionales con sufijos, datos originales preservados, datos nuevos ausentes.
- [ ] Personalizar etiqueta/layout/textos de pasos: IDs/progreso compatible permanecen. Cambio Texto↔Número incompatible exige confirmación de archivado; no convierte silenciosamente.
- [ ] Segundo cliente: A y B preparan misma revisión; A guarda, B recibe 412 y conserva elección/borrador sin repetir. RECARGAR CATÁLOGO requiere revisar/reprevisualizar. Un guardado de datos también invalida el preview.
- [ ] Exportar/restaurar en TEMP mediante backup existente. Restauración completa, no selectiva; revisar warnings y fuente/fecha de registros restaurados.
- [ ] Volver a DECK: tema, cabina, página, editor, macros, OBS y AFK conservan políticas anteriores; navegar no cambia AFK ni ejecuta acciones.

Estas casillas son un procedimiento para repetir, no una afirmación de que cada flujo fue ejecutado manualmente. El [informe](phase-6a-results.md) distingue cobertura automática de comprobación nativa realizada.

## Validación física pendiente (Windows + celular/tablet)

Solo LAN doméstica confiable, sin red pública ni port forwarding. Antes, detener cualquier otra demo en el mismo puerto; no detener el servidor personal para probar.

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --host 0.0.0.0 --port 18766
```

Permite este Python únicamente en Firewall privado y abre `http://IP_DEL_PC:18766`. TEST LOCK debe estar visible; no quitarlo. La demo sigue usando TEMP y bloqueando salida nativa. No confundirla con `start-test.bat`, cuyo editor sí guarda configuración personal. Cierra la demo con Ctrl+C al terminar.

| Prueba física | Resultado a completar |
| --- | --- |
| Celular vertical/horizontal: scroll a todos los widgets y último botón | Pendiente |
| Tablet vertical/horizontal: cinco layouts y stack seguro legible | Pendiente |
| Teclado virtual: notas multilinea, SCU/coma decimal, GUARDAR/RECARGAR accesibles | Pendiente |
| Táctil: checkboxes, flechas/tamaño del diseñador, selects, confirmación/cancelación | Pendiente |
| Modo cabina y pantalla completa: selector DECK/MFD y pantallas accesibles | Pendiente |
| Rotación, bloqueo/reanudación, barras del navegador y safe areas | Pendiente |
| Celular A DECK / tablet B MFD: navegación independiente y 412 entre ediciones | Pendiente |
| Chrome Android y Safari/iPadOS, con versión y tamaño del equipo | Pendiente |

Registrar dispositivo/SO/navegador/orientación/layout, pasos, resultado y captura sin información privada. Fallar usabilidad/visibilidad o seguridad de datos detiene el avance; no comenzar Fase 6B sin aprobación. No certificar aquí hotkeys del juego u OBS reales: todos los flujos son inertes.
