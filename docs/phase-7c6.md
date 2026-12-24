# Fase 7C.6 · Detección de nave y cambio de cabina

**SHIP TRACKING** es una preferencia de navegación MFD del navegador. Empieza en **MANUAL** y se recuerda por dispositivo y dirección del panel. Las pestañas abiertas conservan su propia selección. Usar otra dirección IP, puerto o navegador puede dar lugar a preferencias distintas. No cambia el perfil de DECK ni la distribución de **DEVICE LAYOUT**.

## Prueba sin cambiar tus perfiles

1. Abre [probar-cabina.bat](../probar-cabina.bat) y elige **7 · Todas las cabinas**. Solo en esta sesión temporal, Default contiene las 24 pantallas de las seis naves. Si eliges una sola nave, las demás cabinas no estarán disponibles automáticamente.
2. Selecciona **DEMO** o **LIVE** y el acceso al panel como en la [guía 7C.5](phase-7c5.md). En LIVE la frase de telemetría se introduce solo en la ventana del PC. Mantén las acciones del juego desactivadas. Este lanzador mantiene TEST LOCK en ambos casos.
3. Abre [el panel del PC](http://127.0.0.1:18766/) o, en una red privada de confianza habilitada explícitamente, `http://IP_DEL_PC:18766/`. En **MFD → Default**, selecciona **SHIP TRACKING → AUTO**.
4. En DEMO el simulador 7B informa una Polaris, aunque hayas seleccionado otra pantalla. Verifica **DEMO · Simulado**, **NAVE // POLARIS** y el cambio a su Puente. El simulador no rota por las seis naves.
5. En LIVE busca **JUEGO · Conectado**. Prueba en una Polaris, cambia a Hangar y comprueba que la vista no regresa a Puente mientras sigues en esa nave. Al salir del asiento sin una lectura de nave válida, la pantalla no cambia. Al entrar en otra nave compatible, verifica el cambio de cabina. Deja un segundo dispositivo en MANUAL para comprobar que no sigue al primero.
6. Cierra con Ctrl+C. Las lecturas no se escriben en configuraciones ni backups. La preferencia del navegador puede mantenerse al volver a usar la misma URL.

## Reglas de selección

- Se reconocen Reclaimer, Vulture, Prospector, Polaris, Corsair y Hull C por identificadores y nombres compatibles, no por coincidencias parciales ni por el nombre del perfil. Solo se comparte el modelo reconocido con los clientes autorizados para telemetría. No se muestra el nombre personalizado de la nave. Nuevas variantes o identificadores desconocidos pueden requerir actualizar la lista de equivalencias.
- **MANUAL** muestra el modelo detectado sin navegar. **AUTO** requiere dos consultas consecutivas vigentes con la misma fuente y modelo. Cuando falta la lectura, caduca, se pierde la conexión o no se reconoce el modelo, mantiene la pantalla visible. No sustituye LIVE por DEMO.
- Si ya estás en una pantalla de la cabina detectada, permaneces ahí. Para cambiar de nave, AUTO usa la cabina de fábrica solo si no encuentra una personalizada. Entre las personalizadas, prefiere la cabina del perfil MFD actual; si no la hay, puede pasar a otro perfil MFD con una única coincidencia. Si hay varias opciones equivalentes, selecciona la que prefieras y vuelve a activar AUTO. No se ejecutan acciones al navegar.
- Elegir manualmente otro perfil o una pantalla ajena a la cabina activa devuelve el selector a MANUAL. Cambiar de puesto dentro de una misma cabina conserva AUTO. Pasar a MANUAL fija la pantalla visible. El cambio automático por sí solo no sobrescribe la última elección manual.
- El cambio se aplaza si un campo o una lista tiene cambios sin guardar o hay una operación de datos pendiente. Guarda el borrador o usa **RECARGAR DATOS** si quieres descartarlo. El seguimiento se suspende en el diseñador, en DECK y al ocultar la pestaña.
- La asociación utiliza los identificadores de las pantallas de las plantillas de 7C.4/7C.5 y necesita su **Puente**. Cambiar títulos no rompe la asociación. Si aparece «Sin cabina instalada», incorpora la plantilla desde **DESIGN MFD → SHIP TEMPLATES** solo si quieres guardarla. Si el catálogo cambió en otro dispositivo, usa **RELOAD MFD** después de guardar tus borradores.

En NOVA normal, el inicio con `start.bat` sigue sin lector. Para usar las cabinas guardadas sigue la [guía de inicio con telemetría](phase-7c2.md). Activar AUTO no activa el lector ni modifica TEST MODE.
