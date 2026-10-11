# Propuesta Fase 6 — Ship Operations (no implementada)

Requiere autorización y revisión del checklist físico de Fase 5 antes de comenzar.

## Primera entrega propuesta

Una pantalla operacional por nave, con procedimientos y datos introducidos por el operador. Reutilizar el diseñador, checklist, Manual Data Display y Action Group. No introducir telemetría, radar ni un “estado real de nave” inferido de enviar un hotkey.

1. Acordar casos concretos (preflight, llegada, preparación minería/salvage) y nomenclatura manual/observada/estimada.
2. Diseñar plantillas opcionales de procedimientos con IDs estables. Insertarlas solo tras revisar el perfil destino, sin sobrescribir pantallas personales.
3. Diseñar estado operacional compartido separado de la definición y navegación: modelo de sesión/operación, procedencia, autor local y timestamps explícitos. Lectura/recarga explícita, no conexión en vivo sin nueva aprobación.
4. Añadir recuperación selectiva de archivos históricos: vista previa del registro y definición, revisión capturada, validación del ámbito y confirmación con backup. Nunca restaurar sobre datos nuevos automáticamente.
5. Revisar el crecimiento de datos/archivo histórico y versionado. Definir esquema 2 y migración explícita/backup si se requieren relaciones nuevas; evitar extensiones incompatibles silenciosas del esquema 1.
6. Mantener ActionService como único motor; la definición de un procedimiento no contiene scripts ni ejecución automática por navegación/montaje. Preview siempre local e inerte.

## Criterios de aceptación

- DECK y las 465 pruebas Python/155 contratos JS de Fase 5 continúan verdes.
- Plantillas opt-in no modifican otros perfiles ni datos existentes.
- Un procedimiento mantiene IDs/progreso; datos muestran siempre procedencia y no afirman telemetría inexistente.
- Conflictos detectados entre dispositivos, recuperación con backup y rollback comprobados.
- Pruebas TEMP/fakes y validación real de Android/Safari/tablet antes de una futura publicación.

Fuera del alcance inicial: telemetría real, radar, navegación automática, cálculos avanzados, sincronización en tiempo real, plugins JS arbitrarios y cambios de comportamiento AFK.
