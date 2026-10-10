# Fase 1A — Propuesta previa: simulación, AFK y cancelación

Política escrita antes de alterar AFK y aprobada explícitamente por el usuario: “Sí, conflicto y parada confirmada (recomendado)”.

## Política propuesta

- La simulación de un comando no ejecuta teclado, macro ni OBS. El bloqueo del servidor `--test-mode` sigue teniendo prioridad y no se puede desactivar desde otro dispositivo.
- AFK sigue siendo un servicio compartido en el PC. Solicitar AFK en modo prueba mientras existe un ciclo real devuelve conflicto claro, en lugar de devolver silenciosamente el ciclo real como si fuera una simulación. No convierte ni detiene automáticamente el ciclo de otro dispositivo.
- Añadir una operación explícita de parada/cancelación segura: detener AFK, invalidar comandos de teclado y OBS todavía pendientes y solicitar interrupción del hold/pausa de una macro en curso. Liberar todas las teclas enviadas por la app, también si falla la liberación de alguna.
- Activar TEST MODE en el navegador bloquea sus nuevas acciones inmediatamente. Antes de cancelar procesos compartidos, pedir confirmación porque la cancelación afecta al PC y a los demás dispositivos. Si se rechaza o falla la parada, advertir que AFK/acciones de otros clientes pueden seguir activas; no mostrar una garantía global falsa.
- Desactivar TEST MODE no reanuda ninguna macro ni AFK automáticamente. Después de cancelar pueden enviarse nuevas acciones reales de manera explícita, salvo que el servidor tenga simulación forzada.

## Implicaciones y límites

La cancelación de teclado es cooperativa: corta pausas/holds, libera teclas propias y elimina pasos pendientes; no puede deshacer teclas ya recibidas por el juego. Las acciones OBS ya enviadas no pueden revertirse de forma segura; las pendientes se cancelan y las llamadas en curso deben finalizar o vencer su timeout antes de confirmar una parada completa. No usar toggles inversos para intentar deshacer OBS.

La preferencia TEST MODE de un dispositivo no es un bloqueo global persistente para los demás. Para un entorno completamente inerte usar el servidor `--test-mode`, desde su arranque. Cualquier cierre debe parar AFK y cancelar acciones antes de terminar.

No agregar botones gráficos ni rediseñar el panel. Mantener parser, bindings, tiempos y orden normales de macros, acciones OBS y rango aleatorio AFK. Las nuevas diferencias se limitan a conflicto informado, cancelación explícita y seguridad de transición a prueba.

## Persistencia autorizada

Backups y temporales únicos; validación antes de reemplazar; coordinación de lectores/escritores; revisión opaca enviada como ETag y exigida en `If-Match` para CRUD, importación y ajustes AFK. `412` cuando el borrador es obsoleto, `428` si falta revisión. El frontend conserva el borrador y no reintenta automáticamente con una revisión nueva. No migrar JSON personales.

Importaciones de varios archivos requieren journal privado de recuperación: snapshots de bytes anteriores, registro atómico antes del primer reemplazo, restauración atómica ante error y bloqueo de nuevas escrituras si la recuperación no puede concluir. Una interrupción del proceso se recupera antes de servir datos, sin inferir que dos archivos JSON son una transacción atómica del sistema operativo. Nunca borrar el journal o backup si la recuperación falla.
