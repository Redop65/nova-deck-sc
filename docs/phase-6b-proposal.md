# Propuesta Fase 6B — pendiente de autorización

No implementada. Fase 6A termina en la plantilla opt-in, tres pantallas, datos/checklists manuales y seguridad existente. No abre automáticamente trabajo sobre sesiones, históricos o herramientas nuevas.

## Condición previa

Completar y revisar el checklist físico de Fase 5/6A: gestos/scroll, teclado virtual, orientaciones, cabina, dos dispositivos LAN y conflictos. Corregir problemas de usabilidad dentro del alcance acordado antes de ampliar el modelo de datos.

## Alcance que conviene decidir primero

1. Definir si Fase 6B será refinamiento de procedimientos/templates o un sistema explícito de sesiones operacionales. Actualmente referencia de operación es solo texto por widget; no un identificador compartido de sesión.
2. Si se aprueban sesiones, acordar IDs estables, ámbito perfil/sesión, creación/cierre/reapertura, permisos locales, timestamps y qué datos se comparten. No inferir inventario, estado o cantidades de la nave.
3. Diseñar propuesta de esquema versionado y migración opt-in; conservar registros/archives actuales, snapshots/rollback y backups completos. Ninguna conversión automática ni enlace implícito entre los SCU existentes de distintas pantallas.
4. Definir recuperación selectiva antes de implementarla: preview comparativo, registros/definiciones compatibles, confirmación de impacto, nuevos IDs cuando corresponda y revisión global o por ámbito justificada. No usar una importación completa como si fuera fusión selectiva.
5. Decidir cómo resolver concurrencia de datos operacionales sin autosobrescritura. Mantener cancelación y prueba fail-closed y una sola instancia por configuración. Sin estado en vivo salvo aprobación expresa.

## Secuencia y aceptación propuestas

- Diseño y aprobación separados: contratos de datos/API y política de conflictos/recuperación, sin código funcional hasta aprobar.
- Prototipo TEMP con fakes y pruebas de migración reversible, cierres, datos huérfanos, concurrencia, fallos de backup/segunda escritura y restauración.
- Interfaz aditiva MFD, preservando DECK y las tres familias de widgets; preview siempre aislado y manual/calculated/observed claramente diferenciados.
- Aceptación: toda regresión histórica aprobada, configuración personal intacta, cero salidas reales en tests, conflicto visible sin reintento, ningún dato manual presentado como telemetría y validación física documentada.

Telemetría, radar, navegación automática, cálculo avanzado de rentabilidad y sincronización en vivo siguen fuera de alcance sin una autorización adicional concreta.
