# NOVA DECK // SC

Panel táctil local para Star Citizen con controles DECK e instrumentos MFD desde un celular o tablet. Diseño independiente sin logotipos ni imágenes del juego. El lector opcional usa esquemas del SDK con su licencia incluida.

## Descargar NOVA DECK 3 para Windows

En [Releases](https://github.com/Redop65/nova-deck-sc/releases/latest) descarga **NOVA-Deck-SC-3.2.0-win64.exe** (o la versión posterior). Es para Windows 10/11 x64. Incluye Python, interfaz gráfica, OBS WebSocket cliente y el lector opcional. No necesitas instalar Python, Git ni ejecutar comandos. Es un proyecto gratuito e independiente, sin respaldo ni soporte de RSI o Cloud Imperium Games. El instalador no está firmado digitalmente.

1. Cierra NOVA, ejecuta el instalador y revisa la información de uso y privacidad. Se instala para tu usuario en `%LOCALAPPDATA%\Programs\NOVA Deck SC`.
2. Abre **NOVA DECK SC** desde el escritorio o Inicio, escribe el número del modo y pulsa **Enter**. No abras dos servidores sobre una misma configuración. La telemetría no ejecuta acciones. Respeta las [condiciones del SDK](NOVA_7A/RSI-LICENSE.txt); no uses automatización del juego ni macros prohibidas.
3. Permite el acceso solo en redes privadas. El panel no tiene inicio de sesión. En el celular abre la URL que muestra la consola del PC. No expongas ningún puerto a internet.

**Si vienes del ZIP o de un clon:** la instalación queda separada, no busca ni mueve tus archivos. Exporta un backup desde tu NOVA anterior antes de cerrarlo. Importa ese JSON en el nuevo NOVA. Revisa la contraseña de OBS y copia los archivos de iconos personalizados aparte. Conserva la carpeta anterior hasta verificar tus pantallas. El instalador y el desinstalador conservan la configuración bajo `config`; para borrar esos datos por completo retíralos manualmente después de desinstalar.

### Menú de inicio

El instalador ofrece abrir **start.bat** al finalizar. Los accesos principales de Inicio y escritorio abren el mismo menú. En MFD selecciona una cabina y su pantalla Puente para ver los instrumentos 3D sin cambiar tus diseños.

| Opción | Uso |
|---|---|
| 1 · NORMAL | Control del PC con los perfiles instalados, sin telemetría. No pide clave. |
| 2 · LIVE | Controles y perfiles de NORMAL, telemetría de solo lectura, UEX automático y textos de misiones en la red privada. |
| 3 · DEMO | Cabinas con datos simulados y perfiles temporales. Abre MFD → Default. Puerto 18766. |
| 4 · TEST | Prueba los controles sin enviar acciones y sin telemetría. |
| 5 · Actualizaciones | Comprueba GitHub sin iniciar el servidor. Si no instalas nada, vuelve al menú. |
| 6 · DEMO Quantum | Prueba el puente 3D con un salto simulado, perfiles temporales y salidas bloqueadas. |
| 7 · UEX | Habilita UEX para NORMAL durante esta sesión. LIVE ya lo incluye. |
| 0 · Salir | Cierra sin iniciar un servidor. |

**NORMAL y LIVE permiten acciones reales** desde los dispositivos de la red. El lector no envía órdenes al juego, ni activa botones, macros o AFK al recibir datos. Se respeta el TEST MODE guardado en cada navegador. AFK empieza apagado en cada arranque y no se reanuda al cambiar de modo. No uses automatización para evitar la desconexión por inactividad ni macros prohibidas en el juego.

**DEMO, TEST y Probar cabina** bloquean las salidas reales. Para ver telemetría real con ese mismo bloqueo en todo el servidor usa `start.bat --live --test-mode` o el acceso directo **NOVA - LIVE solo lectura (red privada)** del instalador actualizado. Verifica **TEST LOCK** en el panel. En LIVE y TEST los cambios guardados con el editor sí persisten. Para cambiar de modo, detén la consola con Ctrl+C y vuelve a abrir NOVA.

### Mission Control · v3.1.0

**Prueba sin juego:** en `start.bat` elige **3 · DEMO**, abre MFD → Default → MANUAL → MIS PANTALLAS → SCREEN → Mission Control. El ejemplo alterna dos contratos simulados en español e inglés con un intervalo sin seguimiento. No escribe en tus perfiles.

**Universal Mission Control · 14B.3.1:** inicia **2 · LIVE** o **3 · DEMO**, abre **MFD** y elige **SCREEN → [nave] // Mission Control**. Puedes mantener **SHIP TRACKING → AUTO**. En LIVE sigue un contrato en el juego. La pantalla incluye **Registro de misiones** y **Ruta de misiones** cuando hay lectura vigente y permiso para ver los textos.

La pantalla se genera al abrir el MFD para cabinas de fábrica, generadas por catálogo y personalizadas, sin modificar perfiles ni plantillas. Si una cabina ya contiene **Mission Computer**, usa la pantalla donde lo colocaste. Lo mismo se aplica dentro de **MIS PANTALLAS**. Para diseñar una vista propia sigue disponible **DESIGN MFD → WIDGET LIBRARY → MISSION CONTROL → Mission Computer**. La vista previa del diseñador siempre es simulada y silenciosa.

- El lector observa únicamente el contrato que sigues, no la lista completa de aceptados. Muestra título, contratante, objetivo prioritario visible y recuento de objetivos visibles cuando el juego los proporciona. Si cambia la revisión y todavía no llegó su detalle, aparece «Recibiendo objetivo…».
- El contador se calcula con la fecha límite del juego y el reloj del PC. «Plazo alcanzado», «Fin de seguimiento» y un progreso completo **no** certifican éxito, abandono, pago ni fracaso. Sin señal vigente se ocultan las lecturas. No se ejecutan acciones.
- **Historial de sesión**: hasta 24 cambios en memoria del lector del PC, con hora de observación. No se guardan en disco, perfiles, backups o UEX. Cierra el servidor para borrarlos. Una reconexión puede iniciar una nueva observación.
- **VOZ OFF**: pulsa para habilitar avisos de seguimiento, cambios y plazo (5 minutos, 1 minuto y vencimiento). Son frases fijas; no se lee el texto del juego. Solo usa voces locales en español. Si falta una, instala una voz española en el dispositivo y vuelve a pulsar. Funciona mientras el widget está abierto y la pestaña visible, con un solo emisor por pestaña. Al salir de la pantalla se desactiva.
- **Privacidad**: al elegir **2 · LIVE** o ejecutar `start.bat --live`, cualquier dispositivo con acceso al panel puede leer los textos del contrato, incluidos los destinos y el historial. Usa solo una red privada de confianza. Con `start.bat --live --private-missions` los textos quedan en el PC (`http://127.0.0.1:8765`) y la LAN recibe progreso, plazo e historial sin textos. En LIVE con TEST LOCK los textos siguen siendo privados salvo que añadas `--mission-text-lan`. No abras puertos públicos.

#### Registro de misiones y catálogo geográfico · 14B.1–14B.2

En **Mission Computer → Registro de misiones** puedes revisar varios seguimientos observados en esta sesión. Prueba en DEMO: espera el cambio de Port Tressler a Area18, pulsa **Revisar**, ajusta la operación o el destino y pulsa **Confirmar**. Pasados unos 80 segundos empieza el segundo contrato. En LIVE, sigue cada contrato en el juego para que NOVA lo observe.

- **Sugerencia** identifica una recogida, entrega o visita por palabras en español o inglés y un único lugar reconocido. Si faltan datos o hay varios candidatos, revisa el texto original. Una corrección **Manual** no cambia el contrato ni demuestra que hayas realizado la operación.
- El PC conserva en memoria los últimos 32 seguimientos y hasta 8 objetivos por seguimiento, aparte del historial de 24 cambios. Volver a seguir un contrato puede crear otra entrada. Los dispositivos autorizados a ver los textos comparten las correcciones hasta que se cierre el servidor. Si cambió el registro, **Recargar registro** descarta el borrador; revisa antes de confirmar de nuevo. La ubicación del jugador del registro solo se muestra en el PC. Con `--private-missions` la LAN no puede leer ni editar el registro LIVE.
- Con UEX habilitado se consulta el sistema del planificador (inicialmente el detectado o Stanton). En **Registro de misiones → Consultar catálogo** puedes consultar otro sistema sin cambiar el recorrido. Solo se solicitan catálogos públicos completos por sistema: órbitas, terminales y distancias. UEX recibe el identificador del sistema consultado, no tu ubicación precisa, textos, correcciones ni identificadores del SDK. Los datos públicos se reutilizan en `config/geography-cache/` (terminales 12 h, órbitas y distancias 24 h). Sin conexión se usa la última copia válida o una lista mínima de nombres. DEMO está aislada de la red externa.
- El contador indica pares orbitales dirigidos de referencia frente al total utilizable. Solo se consideran de referencia datos 5.x con caché vigente y órbitas identificadas. Un par antiguo o ausente no equivale a distancia cero.

#### Optimización multisistema y mapa galáctico · 14C.1–14C.2

Abre **MFD → SCREEN → Mission Control → Ruta de misiones**. Cada vista elige su sistema sin cambiar la cabina, el perfil ni la navegación de otro dispositivo.

- **AUTO** detecta Stanton, Pyro o Nyx en la jerarquía de ubicación que recibe el PC. Un punto de salto no identifica el sistema del jugador. En el celular, o si no hay lectura inequívoca, elige el sistema y el origen manualmente. Si tienes objetivos seleccionados, guarda tu ruta antes de confirmar el cambio.
- **Galaxia** muestra los tres sistemas sin escala. Toca uno para explorarlo o usa los botones superiores. El verde identifica la detección y el ámbar el sistema de planificación. **Sistema** muestra cuerpos, estaciones, ciudades y puntos de salto disponibles. Toca un marcador o elige **Explorar ubicaciones → Usar como origen**. Ninguna línea representa una trayectoria segura ni una conexión interestelar.
- En **LIVE**, el cálculo usa por defecto distancias UEX 5.x. Si hay cobertura anterior puedes marcar **Permitir distancias históricas 4.x**. Usarás referencias aproximadas de otra versión; se indican con línea discontinua y versión en el itinerario. Desmarcar la opción detiene el seguimiento para recalcular. La autorización no se guarda ni pasa a otro sistema. Ni siquiera esta opción admite catálogos vencidos.
- Si Pyro solo presenta referencias 4.x, decide si quieres habilitarlas. En Nyx, si Levski u otro destino no tiene órbita validada, aparece sin referencia: no se asigna a una órbita vecina. Prueba **Actualizar catálogo**. Un enlace ausente no se inventa ni se deduce invirtiendo el sentido del viaje.
- **Prueba en DEMO:** selecciona Pyro y marca recogida en Checkmate Station, visita a Orbituary y entrega en Ruin Station. Pulsa **Optimizar ruta**. Repite en Nyx con Delta, Alpha y Theta. Cada ejemplo da 85 Gm con su origen inicial. Son ejemplos locales con distancias ficticias; el registro de la simulación sigue mostrando los contratos de Stanton.

#### Atlas XYZ de Stanton, Pyro y Nyx · 14C.2.1A–C

En **MFD → Mission Control → Ruta de misiones**, elige **Stanton**, **Pyro** o **Nyx** y usa la vista **Sistema**. DEMO y LIVE comparten la cartografía de referencia, disponible sin conexión. Cada estrella tiene un origen XYZ y una escala propios: no compares coordenadas de sistemas distintos.

| Sistema | Base local | Qué encontrarás |
| --- | ---: | --- |
| [Stanton](https://citizenhq.space/api/v1/positions?system=stanton) | 28 | Estrella, 4 planetas, 12 lunas, 4 ciudades, 4 estaciones y 3 saltos. |
| [Pyro](https://citizenhq.space/api/v1/positions?system=pyro) | 26 | Estrella, 6 planetas, 6 lunas, 11 estaciones y 2 saltos. Pyro IV se agrupa con Pyro V; puedes consultar cada uno por separado. Checkmate Station corresponde a Checkmate. |
| [Nyx](https://citizenhq.space/api/v1/positions?system=nyx) | 19 | Estrella, 3 planetas, 13 estaciones y puntos de tránsito, y 2 saltos. Levski tiene coordenadas propias; no se le asignan a Delamar. |

- **Explorar ubicaciones** muestra el cuerpo de referencia y X/Y/Z en km desde la estrella. En **2D Eco → Centrar**, +X apunta a la derecha y +Y hacia arriba; en 3D se proyecta también Z. Los círculos indican radios de referencia, no órbitas calculadas. Los símbolos no representan tamaños reales. Las ciudades, estaciones y lunas se agrupan junto a su planeta por la escala. El nombre secundario puede cambiar con la selección, el origen o la ruta.
- **Solo consulta** identifica lugares del atlas que no están en el catálogo del planificador. Una parada del itinerario sin XYZ no se dibuja ni se une a través de una ubicación ficticia. El verde identifica el lugar por nombre, no las coordenadas de la nave. Los puntos son estáticos, no siguen la rotación de las superficies ni representan telemetría GPS. El proveedor no indica la versión del juego en esta respuesta.
- **◇** marca estaciones independientes y **⬡** puntos de salto. Al mostrar una ruta, se ocultan algunas etiquetas secundarias para no cubrirla. Puedes seguir tocando sus símbolos o consultar el nombre completo desde el selector.
- **Actualizar XYZ · CitizenHQ** aparece en LIVE con UEX habilitado y conexión permitida. Solo al pulsarlo, el PC puede consultar por HTTPS el catálogo público del sistema elegido. El proveedor recibe el nombre del sistema, no la posición de tu nave, contratos ni perfiles. La fuente es comunitaria: [CitizenHQ](https://citizenhq.space/api) — Daten via UEX Corp, SC Trade Tools, scunpacked & Star Citizen Wiki. Esta consulta es independiente de **Actualizar catálogo** (UEX). DEMO no consulta CitizenHQ.
- NOVA convierte metros a km, verifica sistema, jerarquías y puntos de referencia, y reutiliza el catálogo válido durante 24 h en `config/geography-cache/`. Si falla, conserva la copia anterior señalando su antigüedad o usa la base local redondeada al km. Si la interfaz no recibe el atlas del servidor, indica **Sin escala**. La geometría no crea nuevos tramos ni modifica las distancias UEX, los costes ni los ejemplos simulados.
- **Prueba en DEMO:** marca la recogida en Port Tressler y la visita a Area18, pulsa **Optimizar ruta** y alterna 3D y 2D Eco. El ejemplo usa 60 Gm simulados. A igual cámara, calcular o limpiar la ruta no mueve los planetas. Selecciona Lorville y comprueba que pertenece a Hurston.

#### Zoom planetario · 14C.2.1D

En **MFD → Mission Control → Ruta de misiones → Sistema**, toca un planeta o elige **Zoom planetario**. También puedes elegir una ubicación en **Explorar ubicaciones** y pulsar **Acercar** si tiene un cuerpo asociado. Funciona en 3D y 2D Eco, con el atlas local o actualizado. La vista es temporal e independiente por dispositivo.

- **Órbitas** muestra lunas y otros cuerpos asociados. Toca una luna para explorar sus ubicaciones. **Proximidad** muestra ciudades, estaciones y puestos del cuerpo elegido. Si solo hay una escala con datos, se abre directamente. Si no hay lugares asociados, NOVA lo indica: no coloca estaciones independientes de Nyx sobre un planeta.
- **Explorar ubicaciones** filtra los nombres por el entorno actual, incluidas las lunas del planeta. Úsalo para separar puntos muy próximos. La distancia y **ΔXYZ** se calculan desde el centro del cuerpo, no desde tu nave. Los anillos son guías; el tamaño del globo es simbólico. Un marcador orbital puede agrupar destinos de su cuerpo. Las líneas locales solo unen paradas consecutivas con coordenadas propias visibles en esa escala.
- **◎ Objetivo** localiza un destino reconocido del registro. **Parada N** conserva el número del itinerario optimizado. Pulsar estos accesos solo explora el mapa: no avanza la misión, no recalcula la ruta ni cambia el origen. Para esto último usa **Usar como origen** en un lugar admitido por el planificador.
- La flecha con el nombre del planeta vuelve desde su luna. **← Volver a [sistema]** restaura la cámara anterior. Cambiar de sistema abandona el detalle.
- **Prueba en DEMO:** en Stanton elige **microTech → Órbitas** para ver Calliope, Clio y Euterpe. Pasa a **Proximidad** para distinguir New Babbage de Port Tressler. En Pyro abre **Pyro V** y toca **Pyro IV** para consultar ese planeta por separado.

#### Galactic Navigator · v3.2.0 · 14D

En **MFD → SCREEN → [nave] // Mission Control → Ruta de misiones**, pulsa **Ampliar mapa**. Solo se amplía el navegador galáctico dentro de la ventana actual. **Detalles** muestra u oculta el panel de exploración, referencias y fuentes. **Salir del mapa** o Esc vuelve al mismo plan, sin reiniciar el seguimiento. En horizontal los controles se sitúan a un lado en pantallas bajas.

- Toca un símbolo o su nombre. Si coinciden varios lugares, elige uno en la lista o cancela. Arrastrar gira; separar dos dedos amplía. **Volver a…** sube un nivel. **Centrar** restablece la cámara de esa vista. **2D Eco** reduce la carga gráfica.
- **Mi ubicación** centra el lugar reconocido por nombre en el sistema elegido, no una posición GPS. La ubicación del jugador sigue siendo privada del PC. En la red local puedes elegir un origen manual y utilizar **Siguiente parada** con una ruta optimizada. Un acceso desactivado indica que falta el dato, la ruta o la referencia XYZ. Centrar no altera el origen ni confirma operaciones.
- La cabecera muestra el próximo destino y la distancia **entre órbitas**, no los kilómetros restantes en vuelo. DEMO usa ejemplos simulados, UEX aporta referencias orbitales y las distancias históricas requieren autorización. **Misma órbita** no implica que hayas llegado.
- Ámbar indica la siguiente parada; los números, las pendientes; las flechas, el sentido de los tramos visibles. **✓** indica destinos confirmados manualmente en esta sesión, incluidos los agrupados bajo un planeta. Para confirmar, sal del mapa y usa **Seguir ruta → Confirmar parada**. Al recuperar una copia se conserva su contador, sin inventar nombres de paradas anteriores.
- Si falla CitizenHQ, sigue disponible la última referencia válida o la base local. **Reintentar atlas local** vuelve a consultar al servidor de NOVA sin pedir una descarga externa. Si vence UEX, el seguimiento se detiene: pulsa **Actualizar catálogo**, revisa el origen y vuelve a optimizar. Si falló una descarga, espera cinco minutos antes de volver a solicitarla.

**Cómo probarlo con el juego:**

1. En el PC, `start.bat --live --test-mode` permite comprobar **Mi ubicación** con la telemetría real y **TEST LOCK**. No descarga datos de UEX ni comparte los textos de misiones con el celular. Cierra ese servidor antes de cambiar de modo.
2. Para la prueba completa, en una red privada de confianza abre **start.bat → 2 · LIVE**. Este modo comparte textos de misiones, habilita UEX y permite los controles normales del PC. Sigue un contrato, elige el origen manualmente en el celular, optimiza, amplía, gira el dispositivo y vuelve al plan. Verifica que tocar una parada no la confirma y que solo **Confirmar parada** avanza el itinerario local. No necesitas editar los perfiles.

#### Mission Route Optimizer · 14B.3

En **Mission Computer → Ruta de misiones**:

1. Sigue cada contrato en el juego para que NOVA reciba los objetivos visibles. Si un destino no se reconoce, corrígelo en **Registro de misiones** usando el nombre del catálogo. La ruta solo admite lugares inequívocos del sistema seleccionado.
2. Selecciona el origen. En el PC, **AUTO** usa el lugar más específico que reconoce en la jerarquía del sistema. En el celular elige el origen manualmente: la ubicación del jugador no se comparte en este instrumento.
3. Marca de 1 a 11 objetivos **pendientes** entre los seguimientos registrados. Desmarca lo ya realizado y evita duplicados. Si eliges una entrega sin su recogida anterior, confirma **Ya llevo esta carga** únicamente si corresponde.
4. Pulsa **Optimizar ruta**. NOVA combina los seguimientos, mantiene el orden de los pasos seleccionados dentro de cada uno y agrupa las operaciones consecutivas en el mismo lugar. Muestra la siguiente parada, distancia orbital estimada en gigámetros (Gm) y ahorro frente al orden cronológico del registro, cuando este se puede calcular. Para actualizar el recorrido automáticamente, pulsa **Seguir ruta**.

**Alcance:** por defecto minimiza la distancia entre órbitas de un solo sistema con tramos directos disponibles, sin regreso. No incluye recorridos locales ni verifica la viabilidad de un salto. Si faltan referencias vigentes, actualiza el catálogo o ajusta la selección. El cálculo es local; no modifica contratos, controles ni perfiles ni ejecuta navegación en el juego.

**Prueba en DEMO:** espera unos 85 segundos desde el arranque para tener dos seguimientos. Desde Port Tressler elige su recogida, la visita y entrega de Area18 y la recogida de Lorville. Deben aparecer tres paradas: Port Tressler → Lorville → Area18 (60 Gm en lugar de 85 Gm). Estas distancias son ficticias y no se usan en LIVE.

#### Seguimiento dinámico de ruta · 14B.4

- En **Mission Control → Ruta de misiones**, después de optimizar, pulsa **Seguir ruta**. El encabezado indica la próxima parada y la distancia orbital restante. El cálculo se actualiza al cambiar el origen, los objetivos seleccionados o el registro. Los objetivos nuevos requieren selección. Si un destino seleccionado se corrige o desaparece, revisa la selección y vuelve a iniciar el seguimiento.
- En el PC con origen **AUTO**, una ubicación coincidente es un aviso, no prueba de aterrizaje, recogida o entrega. Cuando termines **todas** las operaciones agrupadas en esa parada, pulsa **Confirmar parada** y revisa la lista. Al aceptar se retiran del recorrido local y se recalcula el resto. Con origen manual (también en el celular), la parada confirmada pasa a ser el nuevo origen. No cambia el contrato en el juego.
- **VOZ ON** habilita avisos locales en español de cambio de parada, coincidencia de ubicación y fin del recorrido. El nombre se muestra en pantalla; la voz usa frases fijas. **Detener seguimiento** conserva la selección; **Limpiar** la borra. Al salir de la pantalla, recargar o perder la lectura vigente se puede perder la selección no guardada.

#### Mapa, estimaciones y copias de ruta · 14B.5–14B.8

En **MFD → SCREEN → Mission Control → Ruta de misiones**, selecciona los objetivos. Abre **Quantum · Prioridad · Guardar ruta** para ajustar el cálculo y pulsa **Optimizar ruta**.

- **Mapa:** arrastra para girar, usa dos dedos o **− / +** para ampliar y **Centrar** para restablecer la vista. **2D Eco** evita usar WebGL; sin WebGL el mapa se muestra en 2D. Los tres sistemas usan su propio atlas XYZ de referencia cuando está disponible. Los números corresponden al itinerario; ámbar indica la próxima parada, verde el lugar detectado y O el origen.
- **Quantum:** introduce la velocidad media en km/s, los puntos porcentuales de tanque que consumes por Gm y los minutos por parada. Sin velocidad o consumo la estimación correspondiente queda en blanco (—). El tanque observado y el tiempo restante del salto en curso, si están disponibles, son lecturas separadas del cálculo de la ruta. No se estima el coste del combustible en aUEC.
- **Prioridad:** por defecto se usa **Menor distancia**. **Vencimiento primero** antepone contratos con plazos futuros, del más cercano al más lejano. Los vencidos y sin plazo quedan detrás. **Mayor aUEC/h** requiere el neto manual de cada contrato y una duración positiva. Se compara cada contrato por separado desde el origen, no se garantiza el máximo beneficio global. Los empates se optimizan por distancia. Revisa plazos y gastos reales; los avisos dependen del reloj del dispositivo.
- **Ejemplo DEMO:** desde Port Tressler marca la recogida allí y la visita a Area18. Con 60 Gm, 100000 km/s, 0,3 % por Gm, 1 minuto por parada y 60000 aUEC netos, el resultado es 12 minutos, 18 % de tanque y 300000 aUEC/h. Son valores ilustrativos, no parámetros de una nave real.
- **Guardar ruta:** guarda una copia por sistema y modo (LIVE o DEMO) en el navegador de ese dispositivo y dirección de NOVA. Las copias anteriores siguen en Stanton. Guarda de nuevo tras avanzar para actualizarla. Tras reiniciar, abre el mismo sistema, modo y dirección con lectura válida y catálogo vigente. Pulsa **Recuperar → Abrir copia**. NOVA recalcula los objetivos pendientes, sin reactivar seguimiento ni vincularlos a contratos actuales. Si usabas AUTO, se toma la ubicación actual disponible. Revisa la carga y los plazos antes de seguir. **Volver a contratos actuales** sale de la copia.
- **Privacidad:** la copia local incluye destinos, operaciones, carga confirmada, progreso, plazos, ingresos, parámetros y origen manual. No incluye títulos, texto original, identificadores del juego ni la ubicación automática. No viaja en los backups ni a UEX. En un equipo compartido usa **Borrar copia → Confirmar borrado**. Borrar los datos del navegador también elimina la copia.

### Conectar LIVE en Windows

1. Abre el juego en el mismo PC. En **Options → Comms, FOIP, VR & Head Tracking** elige **Local Services Access: Local Only**, **Game Telemetry: Yes** y **Game Telemetry Actions: No**.
2. Selecciona **2 · LIVE**. En la ventana de NOVA usa **Pegar** o escribe la **Game Telemetry Passphrase** del juego, nunca tu contraseña RSI. **Mostrar frase** permite revisar la entrada nueva. No compartas capturas con la clave visible. Elimina la frase del portapapeles y su historial después de pegarla.
3. **Probar conexión** solicita una lectura local sin guardar nada. Si falla, corrige la frase o los permisos y vuelve a probar sin reiniciar. Se eliminan espacios exteriores al pegar, sin alterar mayúsculas ni espacios internos. No regeneres la frase entre la prueba y la conexión.
4. Si quieres conservarla, marca **Recordar en este equipo** (opcional). **Conectar** vuelve a validar con el juego antes de guardar y abrir el panel. Si Windows no permite guardar, desmarca la casilla y conecta solo para esa sesión. Si no tienes el juego abierto, usa **3 · DEMO**.

La clave se guarda solo si lo solicitas, en **Administrador de credenciales → Credenciales de Windows → Credenciales genéricas → NOVA-DECK-SC/Telemetry**, bajo tu usuario de Windows. No aparece en JSON, backups ni en la interfaz web. No uses la opción de recordar en cuentas de Windows compartidas. Para reutilizar la clave guardada, deja el campo vacío y pulsa **Conectar**. No se muestra la frase almacenada. Para sustituirla, pega la nueva, marca **Recordar** y conecta. Si no marcas la casilla, se conserva la anterior. **Olvidar clave** borra la entrada tras confirmar. La desinstalación no la borra: olvídala antes o elimínala desde Windows.

Si durante la sesión se regenera la frase, cierra NOVA y entra otra vez en LIVE. «Permiso denegado» es distinto de «Clave rechazada»: revisa primero los ajustes del servicio local. Si falta Tcl/Tk en una instalación desde código fuente, NOVA ofrece entrada oculta en consola sin guardado. La versión instalable incluye la ventana.

### Actualizaciones

El inicio normal comprueba en el PC las versiones estables de GitHub. Tras una comprobación satisfactoria sin novedades o si aplazas, espera 24 horas para repetirla al iniciar. También puedes usar **Inicio → NOVA DECK SC → Buscar actualizaciones** o `actualizar-nova.bat`. Si hay una versión nueva, pulsa **S** para descargar y abrir su instalador, o **Enter** para seguir sin actualizar. Cierra NOVA y haz un backup antes de instalar. Se conservan perfiles, ajustes, datos, respaldos e iconos propios con nombres distintos a los distribuidos. El instalador no actualiza el código de una copia Git.

Se consulta únicamente la API pública de GitHub y, al aceptar, la descarga del repositorio Redop65/nova-deck-sc. Se comprueban tamaño y SHA-256 contra los metadatos HTTPS del mismo release; esto no sustituye una firma del editor. No se envían perfiles ni telemetría. Si falla la consulta, NOVA continúa. Usa **Sin conexión a GitHub**, `start.bat --offline` o crea un archivo vacío `config/.offline` para omitir las comprobaciones automáticas. No hay una ruta de red para instalar software desde el celular.

**Si v2.0.0 muestra «No se pudo comprobar o instalar»**, cierra NOVA e instala la nueva versión desde [Releases](https://github.com/Redop65/nova-deck-sc/releases/latest) sobre la anterior, sin desinstalarla. A partir de 2.0.1 la opción 5 identifica errores de DNS, tiempo de espera, certificados, permisos y HTTP. Ante 403/429 revisa los límites o vuelve a intentarlo más tarde. No desactives la validación de certificados ni abras puertos. El aviso de perfil de red pública de Windows es independiente de la consulta de versiones.

## Qué incluye

- Perfiles por nave con páginas independientes; incluye Default, Prospector y Vulture.
- Páginas Default: Flight, MobiGlas, Combat, Mining, FPS y Camera / OBS.
- Interfaz responsive para celular, tablet y escritorio.
- Teclas simples y combinaciones como `F1`, `Alt+N` o `Ctrl+F12`.
- Catálogo editable en `config/buttons.json`, recargado automáticamente al guardar.
- Editor visual para crear, modificar, mover y borrar botones desde el navegador.
- Modo de prueba visual que no inyecta ninguna tecla.
- Validación de comandos: el navegador solo puede invocar botones declarados en el JSON.
- Mensajes visibles de éxito y error.
- Integración opcional con OBS Studio mediante OBS WebSocket 5.

## Computadora de minería (Fase 8A)

Para probarla, abre **start.bat → NORMAL o LIVE → MFD → CABINA → Prospector** y elige **SCREEN → Prospector // Minería**. En la cabina de fábrica, **GUARDAR TEMPORAL** conserva el lote solo en esa pestaña. No se transfiere a tu perfil.

Para conservar un lote, entra antes de ingresar datos en **MIS PANTALLAS → DESIGN MFD → WIDGET LIBRARY → MINERÍA → Mining Computer**. Agrega el widget a una pantalla editable y pulsa **GUARDAR DISEÑO**. Los diseños existentes no se actualizan automáticamente.

1. Indica la zona, la masa escaneada, la capacidad de bodega, los inertes y los costes del lote. Deja en blanco lo desconocido; escribe **0** si sabes que no hay inertes o costes.
2. Pulsa **+ MINERAL** por cada material (hasta 12 nombres distintos). El porcentaje de roca calcula la parte de la masa escaneada, **no los SCU extraídos**. La suma de porcentajes no puede superar el 100 %.
3. Ingresa los SCU a bordo por mineral, el rendimiento previsto de refinería y el precio por SCU refinado. NOVA suma la carga y los inertes, avisa si superas la capacidad y estima la venta y el neto. Por ejemplo, 10,5 SCU al 90 % dan 9,45 SCU refinados; a 1.000 aUEC por SCU y con 100 aUEC de costes quedan 9.350 aUEC.
4. Pulsa **GUARDAR** antes de cambiar de pantalla. **RECARGAR** recupera el último registro guardado. Cada widget conserva un lote independiente; agrega otro si quieres comparar lotes. Los registros anteriores de Minería y Refinería siguen separados.

**Fuente de datos:** en LIVE, el indicador de operador puede mostrar el modo del juego (por ejemplo, Minería o Escaneo) en solo lectura. La composición, la carga, el rendimiento y los precios son manuales. Los resultados son estimaciones, no cotizaciones en vivo. Un guion indica que faltan datos.

### Mining Assistant · Evaluar roca (Fase 8B)

En **Mining Computer**, completa la capacidad, los inertes y los SCU a bordo por mineral (0 si no llevas nada). Indica el rendimiento y el precio por SCU refinado. Despliega **MINING ASSISTANT // Evaluar roca** debajo de **+ MINERAL**.

- Escribe los **SCU extraíbles** que estimas para cada mineral de la roca. Deja en blanco los que quieras excluir. No se convierten automáticamente los porcentajes de masa a volumen.
- Indica solo el **coste adicional** de extraer y procesar esta roca, sin repetir costes anteriores. Si lo dejas vacío verás la venta, pero no el beneficio.
- El plan ordena por valor de cada SCU bruto (precio × rendimiento), limita la sugerencia al espacio libre y calcula el neto adicional. Con 6 SCU libres, 4,5 SCU a 90 aUEC brutos por SCU y 1,5 a 40 generan 465 aUEC; con 65 de costes quedan 400 aUEC.

Es una simulación temporal que supone extracción selectiva, cantidades divisibles y sin nuevos inertes. No controla la nave, no reemplaza carga ni modifica el lote guardado. **RECARGAR** o salir de la pantalla descarta la simulación.

### Mining Operations & Refinery Manager (Fase 8C)

En **Mining Computer**, abre **MINING OPS // Expediciones y refinería**, debajo de Mining Assistant. Para conservar el historial entre sesiones usa un widget en **MIS PANTALLAS**. La cabina de fábrica es temporal. Cada widget tiene su propio historial.

1. Completa la zona y los costes del lote **sin las tarifas de refinería**. Indica los minutos de trabajo activo, sin la espera de procesamiento. **REGISTRAR EXPEDICIÓN** captura una copia del lote actual y la fecha. El formulario superior no se vacía; actualízalo antes de registrar otra salida.
2. Abre la expedición. Indica la refinería o el proceso, los minutos restantes y la tarifa (0 si es gratis). Pulsa **AÑADIR ORDEN** por cada trabajo. Admite hasta 12 órdenes por expedición y 100 expediciones por widget.
3. Pulsa **GUARDAR** después de confirmar las operaciones. Solo se guardan registros confirmados, no campos a medio completar. **RECARGAR** recupera la última versión guardada. El historial se incluye en los respaldos MFD.
4. Al vencer el plazo aparece un aviso visual en el widget. La hora depende del reloj del dispositivo; no hay notificaciones en segundo plano. Al volver al panel se calcula el tiempo restante. Verifica la entrega en el juego antes de pulsar **MARCAR RECOGIDA**.
5. Tras recoger todas las órdenes (o directamente si no hay órdenes), introduce la venta bruta total, pulsa **REGISTRAR VENTA** y guarda. **REABRIR** retira esa venta de los totales para corregirla.

Los registros son manuales. Antes de vender, se utiliza la estimación del lote si está disponible. El neto descuenta costes y tarifas una sola vez. El acumulado solo incluye ventas registradas: **aUEC/h = suma de netos × 60 / suma de minutos activos**. Una venta de 500 con 100 de costes y 50 de refinería, en 30 minutos activos, aporta 350 aUEC netos y equivale a 700 aUEC/h.

### Mining Intelligence (Fase 8D)

En **Mining Computer** despliega **MINING INTELLIGENCE // Catálogo y análisis**. No necesitas cambiar el diseño. El catálogo y los métodos pertenecen a ese widget. Pulsa **GUARDAR** en una pantalla propia para conservarlos e incluirlos en los respaldos. En la cabina de fábrica son temporales.

1. **Catálogo:** pulsa **+ PRECIO** e indica mineral y aUEC por SCU refinado. Admite hasta 100 nombres distintos. **USAR** añade una fila al lote o copia el nuevo precio al mineral del mismo nombre, previa confirmación si ya tenía precio. Cambiar o borrar una cotización no modifica el lote ni las expediciones anteriores. Los precios son manuales, no consultas al mercado.
2. **Comparar refinado:** completa en el lote los SCU a bordo por mineral, los precios y los costes sin refinería (0 si no los hay). Con **+ MÉTODO** crea hasta 12 alternativas con nombre, recuperación, tarifa total por lote y duración en minutos. El porcentaje de cada alternativa se aplica por igual a todos los minerales en lugar del rendimiento individual. La comparación no modifica el lote ni crea órdenes.
3. **Resultados:** se ordenan por neto estimado, con el método más corto primero en caso de empate. Ejemplo: 10 SCU a 100 aUEC, costes 50 y tarifa 30, al 90 % darían 9 SCU y 820 aUEC netos. Las tarifas y duraciones son las introducidas: revísalas cuando cambie el lote.
4. **Zonas:** se agrupan las ventas de **MINING OPS** por zona, sin distinguir mayúsculas. Se muestran ventas, minutos activos, neto y aUEC/h, de mayor a menor rentabilidad. Las barras comparan magnitudes; las pérdidas llevan signo negativo y barra roja. Las expediciones sin venta no cuentan; las ventas de 0 sí. La clasificación refleja solo tu historial registrado.

### Mercado UEX opcional (Fases 8E.1 y 8E.2)

1. Abre **start.bat → 2 · LIVE** para habilitar UEX automáticamente (también con `start.bat --live`). En NORMAL sigue siendo opcional: elige **7 → 1** o usa **start-uex.bat**. DEMO y TEST LOCK mantienen las consultas desactivadas.
2. Abre **MFD → Prospector → Minería → Mining Computer → MINING INTELLIGENCE → CONSULTAR UEX**. El servidor del PC obtiene el [catálogo público de UEX](https://uexcorp.space/api/documentation/id/get_commodities/) por HTTPS, sin clave. UEX recibe la conexión de red, no datos de la partida, perfiles, inventario ni credenciales. No se abren puertos adicionales.
3. Selecciona un mineral refinado y pulsa **IMPORTAR PRECIO**. Revisa la confirmación: si ya existe ese nombre, se sustituye su precio y se vincula a UEX. **USAR** copia el precio al lote actual. **GUARDAR** conserva el catálogo en un widget propio; la cabina de fábrica sigue siendo temporal.
4. Para renovar precios, pulsa **CONSULTAR UEX** y después **ACTUALIZAR VINCULADOS**. Solo cambia las referencias UEX del catálogo que tengan precio disponible. Editar un nombre o precio a mano desvincula esa entrada. No se recalculan expediciones ni se modifican automáticamente lotes.

Son promedios comunitarios de venta por SCU refinado, no precios en vivo ni de una terminal concreta. La fecha indica la descarga, no cuándo se reportó una venta. Se excluyen los materiales en bruto y no se importan cotizaciones nulas o en cero.

La caché local en `config/market-cache/` se comparte entre dispositivos. La primera consulta tras una hora intenta renovarla. Si UEX falla, se marca la copia antigua y se espera cinco minutos antes de volver a intentar una descarga. Sin caché puedes seguir trabajando manualmente. Para usar solo la caché ejecuta `start.bat --uex --offline`; también se respeta `config/.offline`. La caché se mantiene separada de los respaldos; los precios importados y guardados en pantallas propias sí forman parte de los datos MFD.

### Market Destination Advisor (Fases 8E.3 y 8E.4)

1. Inicia **start.bat → LIVE** o **7 → NORMAL**. En **MFD → Prospector → Minería → Mining Computer** introduce los SCU en bruto a bordo por mineral y los costes del lote, sin transporte ni refinería. Usa los nombres de minerales refinados del catálogo UEX. Escribe 0 si no hay coste.
2. Para simular refinado, agrega uno o varios métodos en **Mining Intelligence → + MÉTODO**. Define recuperación, tarifa total y minutos. El asesor usa precios por terminal, no necesita precios manuales por mineral.
3. Abre **MARKET DESTINATION ADVISOR // UEX** debajo de Mining Intelligence. Indica el coste de transporte de cada alternativa (por defecto 0, temporal y común a sus destinos) y pulsa **COMPARAR DESTINOS**. Despliega las terminales para ver fechas, precios y demanda por mineral. La carga se calcula en el navegador y no se envía a UEX.

**Venta en una sola parada.** Se priorizan terminales que cotizan todo el lote, primero con demanda suficiente, después desconocida y por último insuficiente. Dentro de cada grupo se compara la venta según demanda cuando existe y, si no, el total teórico. Las cotizaciones parciales no se usan para calcular la diferencia. La demanda prevista no garantiza la venta: 0 no equivale a dato desconocido (—).

**Neto teórico** = venta completa menos costes del lote, transporte y, si corresponde, tarifa del método. El **neto según demanda** limita cada cantidad a los SCU previstos y descuenta todos los costes sin valorar la carga sobrante. La diferencia entre refinar y vender en bruto es teórica; no descuenta tiempo de espera. Si falta el precio completo de una alternativa no se calcula ventaja.

**Refinerías.** El promedio pondera las bonificaciones por los SCU en bruto de cada mineral. Si faltan datos se indica cobertura parcial. Es una referencia separada, no un incremento automático de tu recuperación ni una tarifa confirmada. Los cambios de transporte y los resultados no se guardan ni crean órdenes.

Fuentes comunitarias: [comercio](https://uexcorp.space/api/documentation/id/get_commodities_prices_all/), [venta en bruto](https://uexcorp.space/api/documentation/id/get_commodities_raw_prices_all/) y [bonificaciones](https://uexcorp.space/api/documentation/id/get_refineries_yields/). Las cachés son independientes: una hora para precios y catálogo, 24 horas para bonificaciones. Consulta de nuevo para renovarlas; la fecha de descarga no sustituye a la de modificación del reporte.

## Salvage, carga y rutas comerciales (fases 9–11)

Prueba las cabinas de fábrica **Reclaimer / Vulture → Salvage y Bodega** o **Hull C → Carga y Ruta**. Sus formularios son temporales. Para conservar datos, entra en **MFD → MIS PANTALLAS → DESIGN MFD → WIDGET LIBRARY → SALVAGE Y LOGÍSTICA**, añade el instrumento y guarda el diseño. Pulsa **GUARDAR** en cada formulario antes de cambiar de pantalla. Cada widget tiene datos independientes; no importa ni reemplaza registros de Ship Operations.

- **Salvage:** introduce RMC y Construction Materials ya estibados, precios por SCU, gastos, minutos y tripulación. El depósito pendiente queda fuera de la ocupación y del valor de venta. El reparto es equitativo.
- **Carga:** añade hasta 24 mercancías con volumen, compra y venta por SCU. Indica los gastos totales y el capital para comprobar el margen y los fondos. Si algo no tuvo coste, escribe 0; un precio desconocido no equivale a cero.
- **Rutas:** planifica hasta 24 tramos con una mercancía por tramo. Cada venta financia la compra siguiente. Marcar un tramo como completado no lo descuenta de la previsión. Revisa avisos de capacidad, fondos y continuidad.

Con **start.bat** puedes trabajar manualmente. Para **CONSULTAR UEX**, elige **LIVE** o **7 → NORMAL**. En carga usa el nombre de producto del catálogo. Salvage y carga comparan terminales que cotizan todo el manifiesto. En rutas indica capacidad, capital, mercancía, gastos y minutos; elige una propuesta para añadirla al plan. Las sugerencias utilizan stock y demanda cuando se conocen. Verifica precios, disponibilidad, atraque y trayecto en el juego: no se calculan distancias ni se ejecutan operaciones. La carga es manual, no telemetría.

## Landing Assist (Fase 7C.8C)

En **MFD → MIS PANTALLAS → DESIGN MFD → WIDGET LIBRARY → INSTRUMENTOS DE VUELO**, agrega **Landing Assist**. Las pantallas existentes no se modifican automáticamente. La vista previa del diseñador muestra un ejemplo simulado de descenso a 6 m/s con 42 m de altura radar. En la [demo temporal](#pfd-y-flight-systems-fase-7c8b) elige **SCREEN → Landing Assist // MASTER WARNING** para ver ambos paneles con la simulación de vuelo normal, que no necesariamente dispara avisos.

- **Altura radar** mide el terreno bajo la nave. La barra indica descenso a la izquierda y ascenso a la derecha; su escala se limita a ±10 m/s, pero la cifra muestra el valor completo.
- **Al terreno · est.** proyecta el descenso actual, no detecta obstáculos ni garantiza una zona de aterrizaje. **Frenado total · est.** estima el recorrido si continúa la desaceleración de la nave, no la altura necesaria para frenar. Si falta una estimación fiable se muestra **—**.
- **Descenso rápido**: con descenso de al menos 3 m/s y una estimación válida, NOVA avisa en ámbar a 10 s o menos y en rojo a 5 s o menos. Son referencias de NOVA, no límites oficiales por nave. Sin estimación, en tierra o durante el tránsito Quantum no se genera este aviso. No se envían controles al juego.
- **MASTER WARNING** evalúa esta señal aunque no agregues Landing Assist. ACK reconoce el aviso; al pasar a crítico vuelve a requerir reconocimiento. Las lecturas de vuelo caducan al segundo: perder la señal no equivale a resolver el incidente. El resto de alertas conserva su vigencia habitual.

## PFD y Flight Systems (Fase 7C.8B)

En **MFD → MIS PANTALLAS → DESIGN MFD → WIDGET LIBRARY → INSTRUMENTOS DE VUELO**, elige una pantalla editable o crea una nueva. Agrega los instrumentos que quieras, ajusta la posición y el tamaño en cada dispositivo y guarda el diseño. No se insertan automáticamente en las cabinas de fábrica ni sustituyen a **Vuelo**.

- **PFD**: brújula, velocidad, altitud sobre el nivel del mar, altura radar sobre el terreno, velocidad vertical, G y pico G. **Aceleración** (variación de rapidez) y **Giro** son cálculos de NOVA sobre el último segundo, no lecturas directas.
- **Flight Systems**: Coupled/Decoupled, Cruise, limitador, G-Safe, ESP, compensación de gravedad, estabilidad, asistencias de proximidad y aterrizaje, boost, tren y VTOL. ON/OFF indica si la asistencia está activa, no si el piloto puede cambiarla. Los indicadores no ejecutan comandos.

En **LIVE**, entra en el asiento de la nave y cierra los menús del juego. **—** significa que la lectura no está disponible. Ambos instrumentos comparten la misma consulta. Si la muestra tiene un segundo o más de antigüedad se descarta. La vista previa del diseñador usa ejemplos fijos, no datos del juego.

Para probar ambos con datos simulados en movimiento sin editar perfiles, ejecuta en la raíz del proyecto:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --telemetry-demo --port 18784
```

Abre [la demo temporal](http://127.0.0.1:18784/) y elige **MFD → Default → MIS PANTALLAS → SCREEN → PFD // Flight Systems**. Usa Ctrl+C para cerrar la demo. Los cambios en esta instancia temporal se descartan.

## Cálculos de vuelo (Fase 7C.8A)

En DEMO o LIVE, el lector utiliza hasta 30 segundos de muestras en memoria para calcular tendencias de vuelo, frenado, aproximación al terreno y consumo de hidrógeno. Las estimaciones son condicionales y se separan de los datos del SDK. Esta fase no agrega pantallas ni modifica las alertas. Consulta la [guía del motor de vuelo y sus pruebas](docs/phase-7c8a.md).

## MASTER WARNING (Fase 7C.7)

En **MFD → DESIGN MFD → WIDGET LIBRARY → ALERTAS** agrega **MASTER WARNING** a la pantalla que elijas. No se añade automáticamente a las cabinas existentes. Reúne nueve señales de solo lectura desde 7C.8C, con umbrales porcentuales ajustables, prioridad por nave, reconocimiento local (ACK), sonido opcional y silencio de dos minutos.

Solo evalúa lecturas mientras la pantalla del widget está abierta. Si faltan datos, muestra cuántas señales están disponibles; no supone que la nave esté bien. Consulta la [guía para probarlo en DEMO sin editar tus perfiles](docs/phase-7c7.md).

## Lecturas de instrumentos MFD

**—** significa que el dato falta o está fuera del rango aceptado. No equivale a cero ni implica una desconexión. Cada lectura se recupera con la siguiente muestra válida. En **Vuelo**, RADAR indica altura sobre el terreno, no distancia al destino Quantum. NOVA acepta de 0 a 10.000.000 m como límite defensivo de visualización, no como especificación de la nave. A partir de 10.000 m se muestran km. El salto Quantum por sí solo no oculta el radar.

## Quantum Navigation 3D (Fase 12C)

En **MFD → CABINA → Polaris → Puente → Navegación Quantum** encontrarás el nuevo esquema. Funciona también en los widgets Quantum de otras cabinas y diseños ya guardados, sin migrar el perfil.

- **Probar sin juego:** abre **[probar-cabina.bat](probar-cabina.bat) → Polaris → 3 · DEMO Quantum → Solo este PC**. En [el panel temporal](http://127.0.0.1:18766/) entra en **MFD → Default → Polaris // Puente**. El salto de tres minutos se repite con datos simulados. Esta opción pertenece al menú de cabinas, no al de start.bat. La opción 1 conserva la demo de vuelo. Cierra con Ctrl+C antes de cambiar de fuente.
- **Probar con el juego:** en ese mismo menú elige **2 · LIVE**, o usa **start.bat → LIVE** para tus cabinas habituales. El instrumento solo lee datos. La cabina temporal bloquea además las salidas de teclado y OBS. El destino y la ubicación solo se envían al navegador local del PC (localhost o 127.0.0.1), si el SDK los facilita; en la red privada siguen disponibles las lecturas numéricas.
- **Alineación:** el anillo exterior cian representa carga y el interior ámbar, calibración. El estado del motor, combustible Quantum y avisos QDRV proceden del juego. No se deduce que el salto esté autorizado aunque ambos anillos lleguen al 100 %.
- **En tránsito:** distancia restante y tiempo estimado provienen del SDK. NOVA calcula el avance como la reducción porcentual de distancia desde la primera lectura válida del tramo. Si conectas el lector en pleno salto, el 0 % corresponde a ese momento. La línea cian indica lo observado; la discontinua ámbar, lo restante. Los anillos son divisiones de la escala, no puntos de ruta. El esquema no muestra coordenadas, orientación real ni un mapa estelar.
- **Sin datos:** un guion no significa cero. Sin distancia o referencia válida no se dibuja el corredor, aunque exista un tiempo estimado. El indicador se reinicia al cambiar de destino o nave identificable, perder la referencia o salir de tránsito. Las lecturas caducan a los tres segundos. El 100 % del tramo no confirma por sí solo una llegada.
- **Vista:** alterna **Dorsal** y **Perspectiva**. La calidad (**3D · Balance**, **3D · Ultra**, **2D · Eco** o **Clásico**) se guarda por navegador, independientemente de Vuelo y Nave; las vistas previas del diseñador no cambian la preferencia. Si falta WebGL, se usa la proyección 2D.

## Ship Holographic Display (Fase 12B)

En **MFD → CABINA → Polaris → Puente → Nave** elige **Dorsal** o **Perspectiva**. El mismo instrumento aparece en cualquier cabina con el widget **Nave** ya instalado, sin reconstruirla ni guardar el perfil. El esquema de corbeta es orientativo: no representa la geometría real de la nave ni su actitud. **3D · Balance**, **3D · Ultra**, **2D · Eco** y **Clásico** se recuerdan en este navegador independientemente de Vuelo. Sin WebGL se usa la vista superior 2D. La vista previa del diseñador no guarda esta preferencia.

- **Escudos:** el borde luminoso y las barras indican la carga disponible. Una burbuja, proa/popa o proa/popa/babor/estribor corresponden a las 1, 2 o 4 caras que comunica el juego. En dorsal la proa queda arriba y babor a la izquierda. Si solo llega el total, el esquema indica **GLOBAL** y no inventa sectores. El total procede del juego, no del promedio de las caras.
- **Lectura de color:** cian desde 50 %, ámbar por debajo de 50 % y rojo por debajo de 25 % por escudo. Un borde rojo discontinuo indica 0 %; gris y **—** indican una cara sin lectura. Estos colores son referencias visuales de NOVA, independientes de los umbrales configurables de MASTER WARNING.
- **Integridad:** es la salud global del vehículo que entrega el SDK, incluida la de sus componentes. El casco se tiñe de ámbar si baja del 100 % y de rojo por debajo del 50 %. **Baja de integridad** compara dos lecturas consecutivas compatibles. No indica qué pieza se dañó. **Impacto** solo aparece cuando el juego activa su aviso de proyectil; perder escudo en Quantum no basta. Hay un pulso breve si el dispositivo admite animación y no se ha pedido movimiento reducido.
- **Datos:** LIVE utiliza el lector de solo lectura. No guarda historial ni envía acciones. Las lecturas caducan a los 3 segundos; al cambiar la fuente, el modelo detectado o la disposición de escudos se reinicia la comparación. Un aviso muy corto puede pasar entre dos lecturas. Para practicar sin conectar al juego usa **probar-cabina.bat → Polaris → DEMO** (simulación de vuelo).

## Flight Display 3D (Fase 12A)

En **MFD → CABINA → Polaris → Puente**, abre el instrumento **Vuelo**. También funciona en las demás cabinas y en los widgets Vuelo ya guardados, sin migraciones. No sustituye al PFD independiente. Para practicar sin el juego, abre **probar-cabina.bat → Polaris → DEMO** y entra en MFD. En LIVE las lecturas provienen del servicio de telemetría de solo lectura.

- **3D · Balance** es la vista inicial. **3D · Ultra** permite más resolución en pantallas de alta densidad y mayor frecuencia durante el movimiento de cámara. Pulsa **Dorsal** o **Perspectiva** para cambiar el ángulo. El esquema de corbeta es una referencia gráfica común, no un modelo exacto de cada nave ni una medida de cabeceo o alabeo.
- **2D · Eco** usa proyección superior sin WebGL. Si el navegador no admite WebGL o se pierde el contexto gráfico, el indicador cambia a **ESQUEMA 2D**. **Clásico** recupera la brújula original. La selección gráfica se recuerda en este navegador al volver a abrir Vuelo. Las pruebas en el diseñador no guardan esa preferencia.
- **VEL** y **ALT** muestran velocidad y altitud. Las unidades cambian a km/s o km desde 10.000 m/s o m. **RADAR** es altura sobre el terreno y **V/S** es velocidad vertical. El arco representa la magnitud de la fuerza hasta 10 G; el número conserva el signo. **—** significa sin lectura válida.
- La banda inferior comparte los criterios de **Landing Assist** e indica avisos de proximidad del juego. **Est.** es tiempo estimado hasta el terreno, no un dato medido. La ayuda caduca al segundo sin datos recientes; las lecturas básicas caducan a los tres segundos. No se envían órdenes a la nave.

## Cabinas integradas (2.1.0)

En **start.bat → NORMAL o LIVE → MFD**, elige **CABINA** y después **SCREEN**. Reclaimer, Vulture, Prospector, Polaris, Corsair y Hull C están disponibles sin modificar tus perfiles. **MIS PANTALLAS** vuelve a los diseños del perfil. Hull C incluye Puente, Sistemas, Carga y Ruta. Los registros de carga y ruta son manuales, no inventario del juego.

En una cabina de fábrica los registros son temporales de la pestaña. Para guardar de forma permanente, antes de introducir datos elige **PERSONALIZAR CABINA → PREVISUALIZAR PLANTILLA → INCORPORAR PLANTILLA**. Confirma el destino: se añade una copia editable con respaldo, sin reemplazar diseños. Los datos temporales no se transfieren. Las copias se guardan con los perfiles y se incluyen en los backups; las plantillas de fábrica provienen de la aplicación.

## Catálogo automático y cabinas por función (Fase 13)

1. Para obtener el catálogo completo, abre **start.bat** y elige **7 → NORMAL** para explorar o **LIVE** para detectar la nave. Entra en **MFD → CABINA**. Si la pestaña ya estaba abierta, usa **RELOAD MFD**. La primera consulta puede tardar unos segundos.
2. En **MANUAL**, selecciona por fabricante y nombre. Por ejemplo, **MISC Hull B → SCREEN → Carga** incluye Cargo & Trading y el planificador de rutas. **Argo MOLE → Minería** abre Mining Computer. Las cabinas generadas tienen Puente, Sistemas y una tercera pantalla de operaciones. Las seis cabinas especiales conservan sus puestos originales.
3. En **LIVE → SHIP TRACKING → AUTO**, dos lecturas compatibles permiten cambiar de cabina en ese dispositivo. El identificador interno del SDK tiene prioridad. Los nombres de clase pueden diferir del catálogo: si el SDK confirma una nave espacial pero su clase es desconocida o ambigua, se usa **Universal**. A pie, en EVA o sin lectura reciente no se intenta cambiar. Puedes elegir otra cabina manualmente.
4. Para editar, usa **PERSONALIZAR CABINA**. Solo la incorporación confirmada agrega una copia al perfil elegido. AUTO prioriza las copias guardadas; ante varias coincidencias equivalentes, selecciona manualmente. Las plantillas generadas no crean perfiles DECK ni guardan el inventario del juego.

NOVA consulta [UEX /vehicles](https://uexcorp.space/api/documentation/id/get_vehicles/) al cargar el catálogo si no existe una copia válida o han pasado 24 horas. No envía telemetría, nombres personales ni perfiles. Excluye conceptos, complementos y vehículos marcados como terrestres. La función principal es una clasificación orientativa (minería, salvage, médica, exploración, carga, mando, transporte, combate o universal), no una lectura de la actividad actual.

**Sin internet:** se reutiliza la última descarga válida en `config/market-cache/ships-v1.json`. En NORMAL sin UEX no se descarga el catálogo; si aún no hay caché, además de las seis cabinas originales hay diez modelos locales y la cabina universal. Los diseños guardados siguen disponibles aunque falte el catálogo. La demo temporal de cabinas específicas conserva su selección reducida.

## Cambio de cabina por nave (Fase 7C.6)

En **MFD → SHIP TRACKING**, **MANUAL** conserva tu elección y **AUTO** sigue la nave detectada por la telemetría. Cada navegador guarda su preferencia. AUTO prioriza las cabinas personalizadas y usa la de fábrica si no hay ninguna instalada; no instala plantillas, no modifica DECK y espera si hay registros sin guardar. **DEVICE LAYOUT** sigue controlando únicamente el tamaño de pantalla.

Para probarlo sin modificar perfiles, abre [probar-cabina.bat](probar-cabina.bat), elige **7 · Todas las cabinas**, DEMO o LIVE, y abre [el panel temporal](http://127.0.0.1:18766/) → **MFD → Default → SHIP TRACKING → AUTO**. Consulta la [guía de detección y cambio de cabina](docs/phase-7c6.md).

## Cabinas Vulture, Prospector, Polaris y Corsair (Fase 7C.5)

Para probar sin modificar tus perfiles, abre **[probar-cabina.bat](probar-cabina.bat)**. Elige una nave, **DEMO** (simulador) o **LIVE** (juego local en solo lectura) y el alcance de red. LIVE usa la misma ventana local y credencial que el menú principal. Abre [el panel temporal](http://127.0.0.1:18766/) → **MFD → Default → Puente**. TEST LOCK bloquea las salidas reales, no las lecturas. Cierra con Ctrl+C.

Para incorporar una cabina permanentemente, en NOVA normal entra en **MFD → DESIGN MFD → SHIP TEMPLATES** y selecciona la nave. Las cuatro cabinas nuevas comparten Puente y Sistemas y añaden dos pantallas propias. La vista previa del diseñador siempre es simulada. Consulta la [guía de cabinas y prueba LIVE con la Polaris](docs/phase-7c5.md).

## Cabina Reclaimer en MFD (Fase 7C.4)

En **MFD → DESIGN MFD → SHIP TEMPLATES**, elige **Reclaimer // Cabina** en **Plantilla de nave**. Incluye Puente, Sistemas, Salvage y Bodega. Las dos primeras pantallas reúnen los seis instrumentos de solo lectura; las otras dos usan listas y registros manuales. Funciona también sin lector de telemetría.

Elige un perfil existente, pulsa **PREVISUALIZAR PLANTILLA** y revisa las cinco variantes de cada pantalla. Solo **INCORPORAR PLANTILLA** con confirmación añade las cuatro pantallas, con backup previo. No crea perfiles ni cambia botones DECK. Los controles de Salvage son opcionales y empiezan sin seleccionar. La [guía de cabina Reclaimer](docs/phase-7c4.md) explica cómo probarla con archivos temporales y cómo personalizarla.

## Instrumentos de telemetría en MFD (Fase 7C.3)

La opción **NORMAL** inicia NOVA **sin telemetría**. En **MFD → DESIGN MFD → TELEMETRÍA // 7B** puedes agregar Vuelo, Nave, Ingeniería, Navegación Quantum, Piloto y Diagnóstico. Ningún instrumento se instala automáticamente en tus perfiles. La franja de resumen y los widgets comparten el [lector opcional de 7A/7B](docs/phase-7c1.md).

Para probarlo con **datos ficticios y perfiles temporales**, una vez instaladas las dependencias opcionales:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --telemetry-demo --port 18766
```

Abre [el panel de prueba](http://127.0.0.1:18766/) y elige **MFD → Default → Instrumentos 7B**. Verás los seis widgets con datos ficticios. Los cambios de esta demo se eliminan al cerrarla. Consulta la [guía de diseño y uso de los instrumentos](docs/phase-7c3.md) para configurar una pantalla permanente y conectar el juego.

## DECK / MFD (Fase 6A)

El selector **DECK | MFD**, debajo de la cabecera, cambia de entorno sin recargar la aplicación ni reiniciar el servidor. También permanece visible en modo cabina.

- **DECK** conserva botones, páginas, perfiles, macros, editor, OBS, backups, temas y AFK. Al volver se recupera la página visitada y el formulario abierto, si lo había.
- **MFD** carga las pantallas de `config/mfd.json` por el mismo ID de perfil que DECK. Admite Action Group, Operations Checklist, Manual Data Display y seis instrumentos opcionales. La configuración inicial/personal se conserva sin activar widgets automáticamente; los perfiles sin pantallas muestran la grilla vacía, sin cargar las de otra nave.
- Cambiar de modo, pantalla o perfil MFD **no ejecuta comandos ni inicia/detiene AFK**. Un AFK ya activo sigue bajo las políticas de seguridad existentes. Para detenerlo, vuelve a DECK y utiliza su control; navegar no es una parada de emergencia.
- El perfil MFD es independiente del perfil DECK. Todos los dispositivos comparten el mismo backend y motor de ejecución, no sus selecciones de navegación.
- La clave local `nova-deck-navigation-v1` recuerda modo, perfil/página DECK, perfil/pantalla MFD y preferencia de layout. `sessionStorage` conserva la selección de cada pestaña al recargar; una nueva pestaña hereda una vez la última selección de `localStorage`. No hay sincronización entre pestañas/dispositivos. Si el navegador bloquea el almacenamiento, la navegación nueva sigue en memoria, sin garantía de restauración.
- Las preferencias anteriores de perfil, prueba, cabina y tema siguen siendo compatibles. Los borradores no se guardan al recargar/cerrar el navegador; cambia de modo sin recargar para conservarlos.
- Si falla el módulo visual MFD, se vuelve a DECK. Si falla su archivo de configuración o una consulta, el mensaje queda dentro de MFD: puedes usar **RELOAD MFD** o volver a DECK. No se sobrescribe automáticamente un archivo dañado.

No hay migración de `buttons.json`. MFD incluye un editor visual independiente y persistencia de pantallas, layouts y datos manuales. La franja opcional de telemetría no se guarda en esos archivos. El indicador de conexión de DECK y la consulta AFK no indican conexión con el juego.

### Configuración MFD y layouts

`config/mfd.json` tiene `schemaVersion: 1`, `revision` y `profiles`. Cada perfil usa exactamente el `id` de `/api/profiles`, no el nombre visible de la nave; contiene `screens` con ID único dentro de ese perfil, nombre, descripción, `widgets`, `layouts` y `visual`. Cada widget declara `id`, `kind`, `version` y `config`: los tres tipos originales siguen en versión 1; Manual Data Display admite también la versión 2 explícita para texto. Los antiguos `{id, kind}` siguen siendo compatibles: tipos desconocidos/config inválida muestran error aislado. JSON nunca define código ejecutable.

Cada pantalla puede tener variantes independientes: `phone-portrait`, `phone-landscape`, `tablet-portrait`, `tablet-landscape` y `desktop`. El selector **DEVICE LAYOUT** permite Auto o una preferencia local. Auto considera el tamaño disponible, no el modelo del equipo. Si falta la variante, hay superposición, mínimos insuficientes o poco ancho, el renderer indica **STACK SEGURO** y apila todos los widgets sin modificar JSON. Elegir un layout no guarda configuración del servidor.

`config/mfd-data.json` contiene registros con valor, procedencia (`manual`, `calculated`, `observed`, `simulated`, `unavailable`), unidades y fecha ISO 8601 con zona horaria. Un dato no disponible debe tener valor `null`. Los widgets solo escriben datos **manuales**, no información ficticia del juego. El archivo local está excluido de Git; el ejemplo vacío está en `config/mfd-data.example.json`. Si falta, se lee vacío sin crearlo; el primer guardado válido lo crea.

Puedes administrarlos con **MFD → DESIGN MFD**, o conservar el uso de JSON/API. Para guardar por API, lee primero `/api/mfd/revision`, conserva el `ETag` y envíalo en `If-Match`. En un documento completo también conserva su revisión numérica actual: el servidor la incrementa. Ante `412`, no reintentes automáticamente: compara tu borrador con el archivo nuevo. Las revisiones opacas incluyen los cuatro documentos; editar MFD puede invalidar un borrador DECK, sin cambiar las acciones.

El backup descargable versión 2 incluye MFD y sus versiones de esquema cuando existen. No incluye password OBS ni archivos privados de recuperación. Backups versión 1 y `buttons.json` antiguos siguen importándose: **no reemplazan documentos MFD ausentes en el backup**. Antes de importar se validan los documentos y se crea una copia local; una importación fallida restaura todos los archivos involucrados. La importación completa conserva referencias contra los perfiles entrantes.

Los documentos MFD admiten hasta 2 MB cada uno; el backup completo v2 hasta 8 MB para exportación e importación. Los backups antiguos conservan su límite de 2 MB. Una descarga que exceda el límite se rechaza con un mensaje, no se genera un backup imposible de reimportar.

Si MFD está dañado, DECK y su editor siguen disponibles; los backups locales guardan sus bytes originales en una sección privada de recuperación. La exportación descargable se rechaza claramente hasta corregirlo, para no presentar un backup parcial como válido. No subas `config/backups/`, settings o datos personales a GitHub: las copias locales pueden incluir credenciales OBS y base64 **no es cifrado**.

Consulta [arquitectura, formato y API MFD](docs/phase-3-architecture.md), [resultados y riesgos](docs/phase-3-results.md) y [checklist seguro](docs/phase-3-testing.md). Solo LAN confiable: no abrir puertos públicos, DMZ ni túneles hacia Internet.

### Widgets y demo MFD — Fase 4

- **Action Group:** referencias `profile_id` + `button_id` del mismo perfil de pantalla; usa los hotkeys/macros/OBS existentes a través de ActionService, sin duplicarlos. Un ID inexistente o deshabilitado muestra un control inerte, sin sustituciones. El feedback confirma envío/simulación, no el estado de la nave.
- **Operations Checklist:** pasos ordenados con IDs estables, marcar/desmarcar manualmente y **GUARDAR**. **REINICIAR** requiere confirmación. No ejecuta teclas al marcar ni guardar.
- **Manual Data Display:** etiqueta, unidad, mínimo/máximo opcionales y precisión 0–6 decimales. Acepta coma decimal; rechaza fórmulas, valores no finitos y redondeo silencioso. Muestra procedencia/fecha; dato ausente no se presenta como cero.

El progreso/valor se separa por **perfil + pantalla + widget**. Cada borrador conserva su revisión: `412` no sobrescribe ni reintenta. La revisión sigue siendo global; guardar un widget puede invalidar otro borrador. Usa **RECARGAR DATOS** explícitamente para revisar cambios compartidos y volver a editar. Si cambió la definición, usa **RELOAD MFD**. Guarda antes de cambiar pantalla: los borradores de widgets no guardados se descartan al desmontar.

TEST MODE se selecciona en DECK. Action Group simula si TEST está activo, el servidor fuerza prueba, está en preview o hay un editor DECK abierto aunque quede oculto al cambiar de modo. Navegar nunca cancela/reinicia AFK. Para parar acciones del PC, usa los controles existentes de DECK.

Demo de los tres widgets, tres perfiles y dos pantallas, sin tocar configuración personal:

```powershell
.\.venv\Scripts\python.exe -B -m tools.preview --widgets --port 18765
```

Abre `http://127.0.0.1:18765`, selecciona MFD. Siempre TEST y archivos TEMP; sin teclas ni OBS reales. No se incluye una opción live en preview. `examples/mfd-widgets.json` contiene definiciones/layouts editables; la demo usa referencias válidas de los fixtures. Para uso normal futuro, respalda y revisa tus IDs antes de incorporar definiciones por API al documento existente: **no copies la demo sobre configuraciones personales**.

Consulta [contratos, ejemplos, arquitectura y endpoints de Fase 4](docs/phase-4-architecture.md), [informe histórico](docs/phase-4-results.md) y [checklist de widgets](docs/phase-4-testing.md).

### MFD Visual Designer — Fase 5

1. Entra en **MFD → DESIGN MFD**. El editor DECK no cambia.
2. Selecciona perfil, pantalla y variante. Puedes crear, renombrar, duplicar, ordenar o eliminar pantallas y elegir la pantalla inicial de ese perfil. La última pantalla válida visitada en ese dispositivo tiene prioridad al volver.
3. Usa **+ AGREGAR** en el widget elegido. Selecciona la tarjeta para editar nombre, descripción, tipo y presentación. Action Group referencia botones del mismo perfil DECK; permite búsqueda y muestra referencias deshabilitadas/inexistentes. No duplica comandos.
4. Para checklist, agrega/ordena pasos sin cambiar sus IDs al editar textos. Para valores manuales, configura unidad, precisión y límites; no son telemetría.
5. Edita cada una de las cinco variantes por separado. Usa X/Y/Ancho/Alto, flechas y **ANCHO/ALTO ±** en celular; en escritorio también puedes arrastrar las asas **MOVER/TAMAÑO**. Se rechazan superposiciones, coordenadas fuera de grilla y tamaños inferiores al mínimo. **UBICACIÓN SEGURA** repara solo la variante seleccionada, conservando posiciones válidas y ampliando filas si hace falta.
6. **VISTA PREVIA** reutiliza los widgets, pero todos los comandos y valores quedan exclusivamente en memoria. Sus botones GUARDAR no escriben datos operacionales ni envían solicitudes de ejecución. Cambiar de modo no detiene un AFK ya activo: utiliza los controles de parada existentes en DECK.
7. **GUARDAR DISEÑO** valida el perfil completo y guarda en una sola operación con backup previo. No hay autosave. **DESCARTAR** restaura la base cargada; **RECUPERAR GUARDADO** descarta explícitamente el borrador y obtiene la versión actual del servidor. Cerrar el editor/cambiar a DECK conserva el borrador en esa sesión; recargar o cerrar el navegador lo pierde.

Ante un conflicto `412`, el borrador no se sobrescribe ni se reintenta. **REVISAR ACTUAL** muestra el perfil actual del servidor en solo lectura, sin sustituir el borrador ni renovar su revisión. Compara antes de **RECUPERAR GUARDADO** y reaplica conscientemente tus cambios. No hay fusión automática. Guardar datos desde otro dispositivo o desde un widget también invalida revisiones antiguas.

Duplicar copia definiciones con IDs nuevos, **no** copia valores ni progreso. Eliminar widgets/pantallas/pasos, cambiar tipo o introducir una unidad/límites incompatibles requiere revisar y confirmar los registros afectados al guardar. Se conserva el original en `mfd-data.json → archives`, con definición y procedencia, además de un backup completo previo. Un cambio válido de texto o reordenamiento mantiene el progreso por ID; pasos nuevos comienzan sin confirmar.

Para recuperar, utiliza el backup v2 indicado al guardar, desde `config/backups/`, mediante la importación existente en DECK. Es una restauración **completa**, no una fusión de un widget: respalda antes el estado actual. Los archivos históricos no se cargan como datos activos ni hay todavía un botón para restaurar un archivo individual. Los backups privados pueden contener password OBS; no los publiques ni los compartas sin revisar.

Los campos nuevos `initialScreenId`, `widget.visual`, descripción manual y `archives` son opcionales al leer configuraciones anteriores. No se modifica ningún archivo por abrir el editor. Se conservan esquema 1 y envelope de backup v2; código anterior a Fase 5 puede rechazar estos campos al hacer downgrade. Para volver a una versión anterior, conserva también una copia original de tus JSON previa al primer guardado de Fase 5.

El canvas y la vista previa pueden desplazarse internamente para mantener controles legibles. No se escala automáticamente una pantalla grande hasta volverla ilegible. Límites: 100 pantallas/perfil, 100 widgets/pantalla, 120 columnas/filas, 1000 registros archivados y 2 MB/documento; no se purgan respaldos ni archivos históricos automáticamente.

Detalles históricos en [arquitectura y API del diseñador](docs/phase-5-architecture.md), [resultados, capturas y riesgos](docs/phase-5-results.md), [checklist reproducible](docs/phase-5-testing.md) y [propuesta original de Fase 6](docs/phase-6-proposal.md). La implementación opt-in de Fase 6A se explica a continuación.

### Ship Operations / Reclaimer — Fase 6A

La plantilla manual **Reclaimer // Ship Operations** sigue disponible en **Plantilla de nave**. Es **opcional**. Abrir MFD o el diseñador no la instala ni modifica archivos.

1. Reinicia el servidor después de actualizar el código y recarga el navegador. Entra en **MFD → DESIGN MFD → SHIP TEMPLATES**. Si hay un borrador de diseño, se pide confirmación antes de descartarlo para trabajar sobre la configuración guardada.
2. Elige un **perfil destino**. Para un perfil existente solo puedes referenciar sus propios botones válidos. Si no existe Reclaimer, aparece **+ Crear perfil Reclaimer**: elige explícitamente de qué perfil copiar controles. Esa opción copia todas sus páginas y botones, incluidas macros, íconos y acciones OBS; no inventa asignaciones ni modifica los otros perfiles. El perfil origen debe pasar la validación al guardar.
3. Selecciona hasta 12 controles válidos para Bridge. Los deshabilitados no se pueden seleccionar. Si no eliges ninguno, se omite Action Group; puedes agregarlo posteriormente desde el diseñador.
4. Pulsa **PREVISUALIZAR PLANTILLA**. Revisa las tres pantallas y sus cinco variantes. El preview utiliza solo datos SIMULADOS en memoria; ni sus comandos ni sus botones GUARDAR ejecutan teclas, macros, OBS o escrituras operacionales. Los datos de preview se descartan y no se incorporan.
5. **INCORPORAR PLANTILLA** pide confirmación, comprueba la revisión capturada y crea un backup completo previo. Agrega pantallas sin reemplazar ninguna existente; ante IDs ocupados usa sufijos `-2`, `-3`, etc. **VOLVER AL DISEÑADOR** cancela sin incorporar. Cambiar destino/controles invalida el preview anterior.
6. Tras el guardado vuelve al diseñador para personalizar. Cierra el editor y selecciona explícitamente el perfil y la pantalla en MFD; incorporar no cambia automáticamente tu navegación ni la de otros dispositivos. Si el perfil tenía pantallas, mantiene su pantalla inicial; si estaba vacío, Bridge pasa a ser la inicial.

| Pantalla | Contenido manual |
| --- | --- |
| Overview / Bridge | Controles DECK existentes, preflight, referencia de operación y observaciones |
| Salvage Operations | Preparación, recuperación, RMC y Construction Materials en SCU, observaciones |
| Cargo Management | Tipo de material, SCU declarados, cantidad de contenedores, organización, descarga/cierre y observaciones |

Los valores son **registros independientes por perfil/pantalla/widget**, no inventario real. No se suman ni sincronizan SCU entre Salvage y Cargo; tampoco se calculan capacidades, ganancias o estados de nave. Un campo vacío indica dato no disponible, no cero. Cada GUARDAR operacional muestra procedencia MANUAL y fecha. Marcar un checklist no ejecuta comandos; el progreso utiliza IDs estables y solo se persiste al guardar. Guarda antes de cambiar pantalla.

El diseñador incluye **Formato manual: Número / Texto**. Los números versión 1 mantienen sus reglas anteriores. Elegir Texto es una actualización explícita del widget a versión 2 (`valueType: "text"`, `maxLength`, sin unidades/límites numéricos), no una migración automática de archivos. Se guarda como texto literal, nunca HTML, fórmulas ni scripts. La plantilla limita observaciones a 1000 caracteres; en el editor el límite puede ser 1–2000. El navegador aplica un límite conservador a caracteres Unicode de dos unidades (por ejemplo algunos emojis). Cambiar formato no convierte datos existentes: valores incompatibles requieren confirmación y se archivan al guardar el diseño. Código anterior no puede representar los widgets versión 2; conserva un backup anterior si necesitas volver a una versión antigua.

Ante `412`, conserva/copía tu borrador y usa **RECARGAR CATÁLOGO** explícitamente: revisa destino/controles y genera otro preview. No hay reintentos, sobrescritura ni instalación automática. La revisión incluye los cuatro documentos; un dato guardado por otro widget/dispositivo también puede invalidar la incorporación.

Backups y restauración usan el sistema existente, esquema MFD 1 y backup v2 sin cambios. Restaurar es **completo**, no una recuperación selectiva de históricos; respalda antes. Las copias privadas pueden contener password OBS: no las publiques. Utiliza una sola instancia/worker por configuración y solo LAN confiable, sin puertos públicos.

Demo segura: inicia `python -B -m tools.preview --widgets --port 18766`, abre `http://127.0.0.1:18766` y sigue los pasos anteriores. Todas las incorporaciones/valores de esta demo usan fixtures TEMP, TEST forzado y salida nativa bloqueada; no se instalan sobre tus JSON personales.

Consulta [arquitectura/API](docs/phase-6a-architecture.md), [resultados y capturas](docs/phase-6a-results.md), [checklist físico y pruebas aisladas](docs/phase-6a-testing.md) y [propuesta Fase 6B, no implementada](docs/phase-6b-proposal.md). Los widgets de 6A siguen siendo independientes de la telemetría.

### Validación segura de desarrollo

Para probar cambios sin utilizar tus configuraciones ni enviar teclas/OBS reales:

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider
.\.venv\Scripts\python.exe -B -m tools.preview --port 18765
```

El primer comando termina antes de iniciar el segundo. Abre `http://127.0.0.1:18765` para el preview y `http://127.0.0.1:18765/__preview__/contracts` para los contratos JavaScript automatizados. Este servidor separado utiliza JSON sintéticos en TEMP, bloqueo obligatorio de prueba y barreras de teclado, OBS y red saliente. Las rutas de contratos no existen en el servidor normal. Detén el preview con Ctrl+C; no es un reemplazo de `start.bat`.

El [checklist de Fase 6A](docs/phase-6a-testing.md) explica la demo segura desde celular y distingue lo automatizado de lo pendiente en equipos físicos. Los documentos de fases anteriores conservan resultados históricos.

## Requisitos de Windows para el código fuente

- Windows 10 u 11.
- Python 3.11 o posterior, con la opción **Add Python to PATH** habilitada.
- PC y dispositivo móvil conectados a la misma red WiFi/LAN.
- Permiso de Firewall de Windows para Python en redes **privadas** cuando aparezca el aviso.

## Instalación en Windows

Estos pasos solo corresponden al ZIP de código fuente o a un clon. Si instalaste el **.exe**, usa los accesos directos de Inicio.

1. Descarga o clona el proyecto en una carpeta normal de usuario, no dentro de `C:\Windows` ni `Program Files`.
2. Ejecuta `install.bat` con doble clic. Creará `.venv`, instalará y validará las dependencias y ofrecerá crear un acceso directo.
3. Primero ejecuta `start-test.bat`. Este modo bloquea la inyección de teclas.
4. El script muestra dos direcciones: `PC` y `CELULAR`. Abre la segunda desde el teléfono conectado a la misma WiFi.
5. Prueba los botones: la consola inferior debe indicar `SIMULATED`.
6. Detén el servidor con `Ctrl+C` y usa `start.bat` para permitir la salida real de teclado.

`start.bat` valida el entorno, los módulos requeridos, la configuración básica y el puerto `8765`. Detecta la IP de la ruta de red activa, muestra claramente ambas URLs y pregunta si debe abrir el navegador del PC. También avisa si Windows considera pública la red activa.

Opciones útiles:

```bat
start.bat --browser       rem muestra el menu y abre el navegador tras elegir modo
start.bat --normal --no-browser   rem inicio normal directo sin navegador
start.bat --live --browser        rem telemetria real en solo lectura
start.bat --demo --browser        rem cabinas simuladas y temporales
start.bat --test-mode     rem inicia bloqueando la salida real de teclas
start.bat --shortcut      rem crea el acceso directo del escritorio
start.bat --check         rem valida instalacion, red y puerto sin iniciar
```

`update.bat` actualiza y valida las dependencias del entorno existente. No descarga código nuevo desde GitHub; para eso usa GitHub Desktop o ejecuta `git pull` antes de `update.bat`.

### Acceso directo de escritorio

Al terminar, `install.bat` pregunta si deseas crear **NOVA DECK.lnk**. También puedes ejecutar `create-shortcut.ps1` con PowerShell o `start.bat --shortcut`. El acceso directo abre el menú y, al seleccionar un modo, abre el navegador.

### Firewall de Windows

Cuando Windows pregunte por Python, permite acceso únicamente en **Redes privadas**. Deja **Redes públicas** desmarcado. Si el aviso no aparece:

1. Abre **Seguridad de Windows → Firewall y protección de red → Permitir una aplicación a través del firewall**.
2. Busca el Python ubicado dentro de `.venv\Scripts\python.exe` y habilítalo solo para **Privada**.
3. Como alternativa avanzada, crea una regla de entrada TCP para el puerto `8765`, limitada al perfil **Privado**.

Nunca abras o reenvíes el puerto `8765` en el router y no uses DMZ.

## Uso desde el celular

1. Conecta el PC y el celular a la misma red privada WiFi/LAN.
2. Ejecuta `start.bat` y deja abierta su ventana.
3. Escribe en el navegador del celular la URL que muestra el script, por ejemplo `http://192.168.1.42:8765`.
4. Mantén Star Citizen enfocado para los botones hotkey/macro. Las acciones OBS no necesitan que OBS esté enfocado.

## Pantalla completa y modo cabina

- Pulsa **FULL** para solicitar pantalla completa. El navegador exige que esta acción nazca de un toque y algunos dispositivos, especialmente Safari, pueden no ofrecer esa API.
- Pulsa **CABIN** para ocultar título, editor, modo prueba, monitor de comandos y recordatorio. Quedan visibles únicamente conexión, perfil, páginas y botones.
- Pulsa **EXIT CABIN** para recuperar la interfaz completa.
- La preferencia de modo cabina se guarda en `localStorage` de ese celular o tablet.
- La interfaz evita selección de texto, zoom accidental y gestos de doble toque sobre controles. Los botones conservan áreas táctiles amplias en vertical y aprovechan más columnas en horizontal.

### Acceso directo en Android

1. Abre la URL local en Chrome.
2. Abre el menú `⋮`.
3. Elige **Añadir a pantalla de inicio** o **Instalar aplicación**, si aparece.
4. Inicia NOVA DECK desde el nuevo ícono.

### Acceso directo en iPhone o iPad

1. Abre la URL local en Safari.
2. Pulsa **Compartir**.
3. Elige **Añadir a pantalla de inicio**.
4. Abre NOVA DECK desde el ícono creado.

La app incluye manifest y metadatos móviles, pero no se publica en tiendas. Como usa una URL HTTP privada de la LAN, algunos navegadores pueden crear solo un acceso directo en vez de instalar una PWA completa. Es normal y no afecta el panel.

## Temas visuales

El selector **THEME** permite cambiar la apariencia inmediatamente:

- **Dark Default:** negro azulado y cian, apariencia original.
- **Space Blue:** azul profundo con acento celeste moderado.
- **Amber Cockpit:** marrón oscuro y ámbar cálido.
- **Red Alert:** rojo oscuro de emergencia sin saturación excesiva.
- **Industrial Mining:** gris verdoso y tonos minerales apagados.

La selección se guarda en `localStorage`, por lo que cada celular o tablet puede conservar su propio tema. Los colores asignados individualmente a los botones siguen teniendo prioridad para íconos y señales; el tema modifica fondo, superficie, borde, texto, alertas y estado presionado.

Para definir el tema inicial de dispositivos que todavía no tengan una preferencia guardada, edita `config/settings.json`:

```json
{
  "app": {
    "debug": false,
    "log_level": "INFO",
    "default_theme": "space-blue"
  }
}
```

Valores válidos: `dark-default`, `space-blue`, `amber-cockpit`, `red-alert` e `industrial-mining`. El selector se oculta en modo cabina, pero el tema elegido permanece activo.

También puedes activar **TEST MODE** desde la esquina superior de la interfaz. `start-test.bat` es más seguro para la primera prueba porque bloquea la inyección en el servidor y el interruptor no puede desactivarla.

## Uso real con Star Citizen

1. Inicia el servidor con `start.bat`.
2. Abre Star Citizen y deja la ventana del juego enfocada.
3. Toca un botón desde el celular. El PC enviará el binding como si se hubiera pulsado en el teclado.

Los bindings de Star Citizen cambian entre versiones y configuraciones personales. El JSON incluido es un ejemplo inicial: revísalo contra `Options > Keybindings` dentro del juego antes de usarlo. Si el juego se ejecuta como administrador, Windows puede impedir que una aplicación sin elevar le envíe teclas; lo recomendado es ejecutar ambos con el mismo nivel de privilegio.

### Recordatorio de actividad

La esquina inferior muestra una pequeña palanca **MODO AFK**. Al activarla inicia una cuenta regresiva aleatoria. Al llegar a cero envía `F2` automáticamente y programa otro tiempo aleatorio. El ciclo continúa hasta que vuelvas a pulsar **MODO AFK** para apagarlo.

Junto a la palanca puedes escribir un rango entre **1 y 30 minutos**. Por ejemplo, `1-3` hace que cada ciclo elija un tiempo distinto entre 1 y 3 minutos; `4` usa siempre 4 minutos. El rango se guarda de inmediato en `config/settings.json` y, si el modo ya está activo, el siguiente ciclo se programa usando el nuevo rango.

También puedes configurarlo manualmente en `config/settings.json` (reinicia el servidor después de editar el archivo):

```json
"afk": {
  "min_interval_seconds": 60,
  "max_interval_seconds": 180
}
```

El ejemplo equivale a `1-3` minutos. Ambos valores deben estar entre `60` y `1800` segundos y el mínimo no puede superar al máximo. Las configuraciones antiguas con `"interval_seconds"` siguen funcionando: se interpretan con la variación previa de ±30 segundos hasta que guardes un rango nuevo desde la app.

El modo es silencioso: no vibra ni muestra notificaciones emergentes. Usa **TEST MODE** para comprobar los ciclos sin inyectar realmente `F2`. El temporizador se ejecuta en el servidor de Windows: puedes apagar la pantalla del celular o cerrar su navegador y el ciclo continuará. La ventana de NOVA DECK debe permanecer abierta y el PC no debe entrar en suspensión.

En Flight, **Extend / Retract Wings** usa `Alt+K` (la acción de transformación/configuración de nave). **Open All Doors** queda inicialmente deshabilitado con `F9` como atajo sugerido: primero asigna `F9` a la acción correspondiente dentro de `Advanced Controls Customization` y después habilita el botón desde **CONFIG**. No se usa una combinación basada en `O`, porque Star Citizen puede interpretarla como el comando de escudos. La cuadrícula compacta de Flight admite hasta diez botones visibles.

## Integración con OBS Studio

OBS Studio 28 o posterior incluye OBS WebSocket 5. La integración es opcional y viene deshabilitada.

1. En OBS abre **Herramientas → Configuración del servidor WebSocket**.
2. Activa el servidor, conserva normalmente el puerto `4455` y habilita autenticación.
3. Copia la contraseña y edita `config/settings.json`:

```json
{
  "obs": {
    "enabled": true,
    "host": "127.0.0.1",
    "port": 4455,
    "password": "TU_PASSWORD",
    "timeout_seconds": 3
  }
}
```

Reinicia NOVA DECK después de cambiar este archivo. No compartas `settings.json`: contiene la contraseña local de OBS. Si OBS está cerrado, deshabilitado o las credenciales son incorrectas, el botón muestra un error y el resto del panel continúa funcionando.

`config/settings.json` está excluido de Git para proteger la contraseña. El repositorio incluye `config/settings.example.json`; `install.bat` lo copia automáticamente si falta el archivo local.

Tipos de botón disponibles: `hotkey`, `macro` y `obs`. Los botones antiguos sin `type` siguen funcionando. Ejemplos OBS:

```json
{"id":"rec","name":"REC","type":"obs","obsAction":"toggle_recording","color":"red"}
{"id":"scene","name":"Cockpit Cam","type":"obs","obsAction":"set_scene","sceneName":"Star Citizen - Cockpit","color":"violet"}
{"id":"mic","name":"Mute Mic","type":"obs","obsAction":"toggle_mute","inputName":"Mic/Aux","color":"orange"}
{"id":"cam","name":"Webcam","type":"obs","obsAction":"set_source_visibility","sceneName":"Star Citizen - Cockpit","sourceName":"Webcam","visible":true,"color":"cyan"}
```

Acciones admitidas: `start_recording`, `stop_recording`, `toggle_recording`, `pause_recording`, `resume_recording`, `set_scene`, `toggle_mute` y `set_source_visibility`. Los nombres de escena, entrada y fuente deben coincidir exactamente con OBS. También puedes crear y editar estas acciones desde **CONFIG**. En TEST MODE se muestran como simuladas y no se establece conexión con OBS.

## Perfiles por nave

El selector **SHIP PROFILE**, ubicado sobre el panel, cambia todas las páginas y botones sin reiniciar el servidor. El navegador recuerda la última selección en `localStorage`; si ese perfil ya no existe, carga `Default`.

La configuración usa una lista `profiles`:

```json
{
  "title": "NOVA DECK // SC",
  "profiles": [
    {
      "id": "default",
      "name": "Default",
      "pages": [
        {
          "id": "flight",
          "name": "Flight",
          "icon": "◇",
          "buttons": [
            {"id": "landing-gear", "name": "Landing Gear", "keys": "N", "color": "cyan"}
          ]
        }
      ]
    }
  ]
}
```

Para crear un perfil:

1. Copia uno de los objetos dentro de `profiles`.
2. Asigna un `id` único en minúsculas, como `c1-spirit`, y un `name` visible.
3. Personaliza su lista `pages`; cada página contiene su propia lista `buttons`.
4. Guarda el JSON. El nuevo perfil aparecerá al recargar la página, sin reiniciar el servidor.

Los IDs de botones deben ser únicos dentro de un perfil, pero pueden repetirse en perfiles distintos. El editor **CONFIG** modifica únicamente el perfil actualmente seleccionado. Los perfiles de ejemplo usan controles genéricos de vuelo, minería y salvaging; revisa sus bindings contra tu configuración del juego.

Compatibilidad: un archivo antiguo con `pages` en la raíz se carga automáticamente como perfil `Default`. La primera modificación realizada desde el editor lo guardará en el nuevo formato `profiles`.

API local:

- `GET /api/profiles`: lista de perfiles disponibles.
- `GET /api/profiles/{profile_id}`: páginas y botones del perfil.
- `POST /api/commands`: acepta `profile_id` junto con `button_id`.

## Editor visual de botones

Pulsa **EDIT** en la esquina superior derecha. El panel entra en modo edición y los botones quedan marcados; al tocar uno se abre su formulario sin ejecutar la acción. Pulsa **DONE** para volver al funcionamiento normal.

Desde el editor puedes:

- Crear un botón con **NEW BUTTON**.
- Modificar label, ID, perfil, página, hotkey, macro, acción OBS, icono, color o estado.
- Duplicar el botón seleccionado con **DUPLICATE**.
- Moverlo entre perfiles o páginas desde los selectores.
- Cambiar su posición con **MOVE UP** y **MOVE DOWN**.
- Borrarlo mediante **DELETE** y la confirmación posterior.

Cada operación válida se guarda inmediatamente en `config/buttons.json`. Antes de crear, modificar, mover, duplicar o borrar, se guarda una copia completa en `config/backups/`. El servidor escribe primero un archivo temporal y después reemplaza el JSON, reduciendo el riesgo de dejar una configuración incompleta. Los IDs deben ser únicos dentro del perfil y un binding inválido solo puede guardarse si el botón queda deshabilitado.

Como el editor escribe en disco, evita editar `buttons.json` manualmente al mismo tiempo. Esta versión todavía no crea perfiles o páginas nuevas; esas estructuras se agregan directamente en JSON.

## Backup, exportación e importación

Abre **CONFIG** para encontrar el panel **CONFIGURATION BACKUP**.

### Exportar

1. Pulsa **EXPORT JSON**.
2. El navegador descargará un archivo como `nova-deck-backup-20260703-143000.json`.
3. Guárdalo en una carpeta privada.

El JSON incluye perfiles, páginas, botones, macros, colores, rutas de íconos, settings generales y configuración OBS. Por seguridad, **la descarga nunca contiene `obs.password`**. Los íconos se incluyen como referencias `assets/icons/...`; si agregaste archivos de ícono propios, conserva también una copia de esos archivos.

### Importar

1. Pulsa **IMPORT JSON** y selecciona un archivo `.json` de hasta 2 MB.
2. Revisa la confirmación antes de continuar.
3. El backend valida completamente el archivo antes de modificar la configuración.
4. Si es válido, perfiles y botones se actualizan sin reiniciar el servidor.

Si el backup descargado no contiene contraseña OBS, se conserva la contraseña que ya existe en ese PC. Al migrar a otro PC, ingrésala nuevamente en `config/settings.json`.

Antes de cada importación válida se crea automáticamente una copia completa en `config/backups/before-import-*.json`. Esa copia local sí conserva la contraseña OBS para permitir una recuperación en el mismo equipo; la carpeta está excluida de Git y nunca se entrega mediante la API de descarga.

También se puede importar directamente un `buttons.json` antiguo. En ese caso solo se reemplazan perfiles, páginas y botones; los settings actuales permanecen intactos.

Si el JSON está mal formado, contiene botones inválidos o usa una versión de backup no soportada, la importación se rechaza y los archivos actuales no se sobrescriben.

## Edición manual y formato JSON

Edita `config/buttons.json` con un editor de texto. No hace falta reiniciar: el backend vuelve a leerlo después de guardar y la página se actualiza al recargar el navegador.

Ejemplo:

```json
{
  "id": "open-comms",
  "name": "Open Comms",
  "icon": "assets/icons/mobiglas.svg",
  "keys": "F11",
  "color": "cyan",
  "hold_ms": 0
}
```

Añádelo dentro de la lista `buttons` de la página deseada. Campos:

| Campo | Uso |
|---|---|
| `id` | Identificador único, sin repetir en ninguna página. |
| `name` | Texto que se muestra en el botón. |
| `icon` | Ruta local bajo `assets/icons/` o etiqueta corta heredada; puede omitirse. |
| `keys` | Una tecla o combinación separada por `+`. |
| `macro` | Lista opcional de pasos; reemplaza a `keys` cuando se usa. |
| `type` | `hotkey`, `macro` u `obs`; si se omite, se deduce para configuraciones antiguas. |
| `obsAction` | Acción OBS; puede requerir `sceneName`, `inputName`, `sourceName` o `visible`. |
| `color` | `cyan`, `blue`, `violet`, `amber`, `orange`, `green` o `red`. |
| `hold_ms` | Milisegundos que la tecla permanece presionada, entre `0` y `5000`. |
| `disabled` | Opcional. Con `true`, muestra el botón pero impide ejecutarlo. |

Teclas aceptadas: letras y dígitos individuales, `F1` a `F24`, `Ctrl`, `Alt`, `AltGr`, `AltRight`, `Shift`, `Win`, `Enter`, `Esc`, `Space`, `Tab`, `Backspace`, `Delete`, `Insert`, `Home`, `End`, `PageUp`, `PageDown` y flechas. Por ejemplo: `Shift+F4` o `Ctrl+Alt+K`.

### Teclado español y AltGr

Para un binding que Star Citizen muestra como `AltGr + ;` debido a su compatibilidad limitada con el teclado español, escribe `AltGr+Ñ` en NOVA DECK. La app envía **Alt derecho extendido + la posición física de Semicolon (scan code 0x27)**, que corresponde a la tecla Ñ del teclado español. También se acepta `AltRight+Semicolon`; no uses `Ctrl+Alt+Ñ` para este caso.

Quantum Drive incluye `"hold_ms": 1000`, por lo que mantiene `B` presionada durante un segundo antes de soltarla. Esta duración también puede modificarse desde **CONFIG**.

## Ejemplos de configuración

Todos los botones van dentro de `buttons` en una página. Los IDs deben ser únicos dentro del perfil.

Botón simple:

```json
{"id":"lights","name":"Lights","type":"hotkey","keys":"L","color":"amber"}
```

Macro con pausa:

```json
{
  "id": "mobiglas-map",
  "name": "MobiGlas → Map",
  "type": "macro",
  "color": "violet",
  "macro": [
    {"keys": "F1", "delay_after_ms": 500},
    {"keys": "F2", "hold_ms": 0}
  ]
}
```

Botón OBS:

```json
{"id":"mute-mic","name":"Mute Mic","type":"obs","obsAction":"toggle_mute","inputName":"Mic/Aux","color":"orange"}
```

Botón con ícono local:

```json
{"id":"gear","name":"Landing Gear","type":"hotkey","keys":"N","icon":"assets/icons/landing-gear.svg","color":"cyan"}
```

Perfil por nave:

```json
{
  "id": "explorer",
  "name": "Explorer",
  "pages": [
    {
      "id": "flight",
      "name": "Flight",
      "buttons": [
        {"id":"gear","name":"Landing Gear","keys":"N","color":"cyan"}
      ]
    }
  ]
}
```

Agrega el objeto de perfil dentro de la lista raíz `profiles` y recarga el navegador.

## Macros

Un botón puede ejecutar una secuencia ordenada de teclas con pausas. Usa `macro` en lugar de `keys`:

```json
{
  "id": "mobiglas-to-map",
  "name": "MobiGlas → Star Map",
  "icon": "NAV",
  "color": "violet",
  "macro": [
    {"keys": "F1", "delay_after_ms": 500},
    {"keys": "F2", "hold_ms": 0}
  ]
}
```

Cada paso admite:

- `keys`: tecla o combinación que se enviará.
- `hold_ms`: duración de la pulsación; por defecto `0`, máximo `5000`.
- `delay_after_ms`: pausa después del paso y antes del siguiente; por defecto `0`, máximo `10000`.

Las macros admiten hasta 20 pasos y 60 segundos totales. Desde **CONFIG**, pega la lista de pasos en **Macro JSON** y deja vacío **Key / combination**. El modo prueba muestra la cantidad de pasos sin enviar teclas ni esperar las pausas.

## Íconos personalizados

Guarda imágenes propias dentro de `assets/icons/` y referencia su ruta desde el botón:

```json
{
  "id": "landing-gear",
  "name": "Landing Gear",
  "keys": "N",
  "color": "cyan",
  "icon": "assets/icons/landing-gear.svg"
}
```

Formatos admitidos: SVG, PNG, WebP, JPG y JPEG. Usa nombres simples sin espacios, por ejemplo `mining-laser.svg`. Los SVG deben incluir un `viewBox`; se recomienda `0 0 64 64`, fondo transparente y trazos con buen contraste.

- El nombre del botón siempre permanece visible debajo del ícono.
- Si `icon` se omite, el botón muestra solamente su texto.
- Si la ruta no existe o la imagen falla, la interfaz oculta el ícono y conserva el texto.
- Las etiquetas cortas existentes como `COM` o `REC` siguen siendo compatibles.
- Desde **CONFIG**, escribe la ruta en **Icon / local path** y guarda.

El proyecto incluye ejemplos originales para Landing Gear, Quantum Drive, MobiGlas y Star Map. No se incluyen logos ni recursos oficiales.

`Missile Mode` viene deshabilitado porque muchas configuraciones lo asignan a un botón del ratón. Asígnale una tecla dentro del juego, reemplaza `Mouse4` por esa tecla y elimina `"disabled": true`.

## Estructura

```text
StarCitizen/
├── assets/
│   └── icons/            # SVG, PNG, WebP o JPG personalizados
├── app/
│   ├── main.py          # API y servidor web
│   ├── backup.py        # Exportación, validación, importación y rollback
│   ├── config.py        # Carga/validación del JSON
│   ├── models.py        # Esquemas compartidos de botones y macros
│   ├── settings.py      # Configuración de ejecución y debug
│   ├── obs.py           # Cliente opcional de OBS WebSocket
│   ├── keyboard.py      # Parser e inyección de teclas
│   ├── afk.py / cancellation.py / persistence.py
│   ├── services/        # ActionService y validación compartidos
│   └── mfd/             # Persistencia, registro y datos operacionales de widgets
├── config/
│   ├── buttons.json          # Perfiles y acciones editables
│   ├── settings.example.json # Plantilla segura versionada
│   ├── settings.json         # Credenciales locales, ignoradas por Git
│   ├── mfd.json              # Pantallas/layouts/definiciones, schemaVersion 1
│   ├── mfd-data.json         # Datos operacionales locales, ignorados por Git
│   └── backups/              # Copias automáticas previas a importación
├── frontend/
│   ├── index.html
│   └── assets/
│       ├── app.js
│       ├── core/        # API, acciones, preferencias y navegación local
│       ├── shell/       # Selector y ciclo de vida visual
│       ├── views/       # Adaptador DECK y navegación MFD
│       ├── mfd/         # WidgetRegistry, WidgetHost, LayoutRenderer y factories
│       └── styles.css / themes.css / dual-mode.css / mfd-widgets.css
├── examples/mfd-widgets.json # Demo declarativa; no modifica config personal
├── tests/
├── tools/preview.py     # Preview inerte con JSON sintéticos en TEMP
├── docs/               # Informes y checklists por fase
├── install.bat
├── start.bat
├── create-shortcut.ps1
├── update.bat
└── start-test.bat
```

## Seguridad de red local

Esta versión no tiene login. **Cualquier dispositivo que pueda acceder al puerto 8765 puede activar botones y usar el editor para cambiar `config/buttons.json`.** Úsala únicamente en una red doméstica privada y de confianza.

- No abras ni reenvíes el puerto 8765 en el router.
- No la publiques mediante túneles, proxy inverso, VPN pública o servicios cloud.
- No configures reglas de Firewall para redes públicas y no uses DMZ/port forwarding.
- `0.0.0.0` permite escuchar en las interfaces locales del PC; no convierte la app en pública por sí solo, pero sería accesible desde internet si abres el puerto en el router. No lo hagas.
- En Firewall de Windows permite el acceso solo en redes privadas, nunca públicas.
- Detén el servidor con `Ctrl+C` cuando no lo uses.
- Para usar solo el navegador del propio PC, cambia `--host 0.0.0.0` por `--host 127.0.0.1` en el script; el celular dejará de tener acceso.

## Desarrollo y pruebas

```powershell
py -3 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -B -m pytest -q -p no:cacheprovider
python -B -m tools.preview --port 18765
```

Para revisar los contratos JS abre `http://127.0.0.1:18765/__preview__/contracts`. El preview protege también settings y escribe solo en TEMP.

**La suite automatizada y el servidor interactivo son distintos.** Las pruebas usan fixtures sintéticos y archivos temporales; bloquean el acceso a `config/` real, las teclas reales y las conexiones OBS. El servidor con `--test-mode` impide ejecutar acciones, pero el editor/importación todavía pueden escribir configuración real; `--config` no cambia la ruta de settings. No utilizarlo como suite aislada.

## Preparación Dual Mode — Fase 0

Esta fase histórica protegió DECK y preparó regresión sin agregar MFD ni migrar `buttons.json`. El estado actual Dual Mode está documentado arriba en Fase 2.

- [Línea base, respaldo privado y dependencias](docs/phase-0-baseline.md).
- [Ejecutar pruebas aisladas y verificar estabilidad DECK](docs/phase-0-testing.md).
- [Resultados, defectos conocidos y límites de verificación](docs/phase-0-results.md).
- [Propuesta histórica de Fase 1](docs/phase-1-plan.md).

En Windows, desde la raíz, ejecuta `.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider`. No necesitas abrir Star Citizen ni OBS. El informe de Fase 0 conserva resultados históricos; consulta Fase 1A para las correcciones y Fase 2 para el estado actual. Cualquier fallo nuevo debe investigarse antes de avanzar.

## Estabilización del núcleo — Fase 1A

Los cuatro fallos esperados de Fase 0 están corregidos. Esta fase no agrega MFD ni cambia el diseño del panel.

- [Resultados, archivos modificados y límites](docs/phase-1a-results.md).
- [Política aprobada de simulación, AFK y cancelación](docs/phase-1a-safety.md).

### Ediciones desde varios dispositivos

El editor, importación y rango AFK envían la revisión del archivo que viste. Si alguien guardó otro cambio, se rechaza tu operación y se conserva el formulario. No hay sobrescritura ni reintento automático. Copia tus cambios pendientes, recarga o vuelve a cargar el perfil, compara la configuración nueva y aplícalos conscientemente.

Una pestaña antigua puede mostrar “Falta la revisión de configuración”: recarga la página del PC/celular. Los comandos normales de botones no necesitan revisión. Las herramientas que editen por API deben obtener el `ETag` de `/api/config/revision` o `/api/profiles/{id}` y enviarlo en `If-Match`; reciben `428` si falta y `412` si quedó obsoleto. No usar `If-Match: *` para omitir la protección.

### TEST MODE y parada segura

TEST MODE del navegador simula sus nuevas acciones; no es un interruptor global para otros dispositivos. Al activarlo se pide confirmación para detener AFK y cancelar acciones pendientes **de todo el PC**. Si la rechazas, las acciones compartidas pueden continuar. Si AFK ya está activo en otro modo, debes detenerlo antes de reiniciarlo; no se convierte silenciosamente entre real/prueba.

La parada interrumpe holds/pausas, intenta liberar todas las teclas propias e invalida pasos y comandos pendientes. No deshace teclas ya recibidas por el juego ni acciones OBS ya enviadas. Si no puede confirmar la parada, la salida queda bloqueada y aparece un error; vuelve a confirmar cancelación cuando termine la llamada pendiente. Desactivar TEST MODE nunca reanuda un ciclo o macro anterior.

La API de parada es `POST /api/actions/cancel`. Para un servidor completamente inerte, inicia `start-test.bat` / `python -m app.main --test-mode`: el bloqueo también está aplicado dentro de los servicios de teclado, OBS y AFK. Recuerda que ese servidor interactivo sí puede guardar desde el editor; la suite automatizada es la que usa archivos temporales.

### Guardado y recuperación

Backups con nombres únicos y creación sin sobrescribir copias existentes. Las escrituras se preparan en temporales únicos, se sincronizan y se reemplazan atómicamente. La importación registra primero un journal privado con los bytes anteriores; ante error restaura ambos archivos, incluida la ausencia original de settings. Tras una interrupción, se recupera antes de servir configuración.

Si aparece “Recuperación pendiente”, detén el servidor y conserva `config/backups/` completo. No borres archivos `.transaction-*.json`: pueden contener la única copia exacta necesaria. Si hubo una edición externa o el disco sigue fallando, el servidor bloquea acceso/escrituras de configuración para evitar sobrescribirla. Corrige almacenamiento/permisos y reinicia; ante una edición externa, revisa y restaura manualmente una pareja de archivos coherente antes de retirar el journal. No subas estos archivos a GitHub: contienen settings y pueden incluir password OBS (base64 no es cifrado).

Usa una sola instancia/worker del servidor para cada configuración. No edites JSON manualmente durante un guardado/importación; los locks coordinan los clientes de esta app, no otros procesos. El reinicio cambia las revisiones opacas y requiere recargar pestañas antes de editar.

La documentación interactiva de la API queda disponible localmente en `http://localhost:8765/docs`.

## Núcleo compartido — Fase 1B

Fase 1B preparó el núcleo reutilizable y mantuvo DECK como única interfaz en esa etapa. Fase 2 agrega el shell y el entorno MFD inicial sobre ese núcleo; sigue sin requerir React, Node.js ni dependencias nuevas.

- `app/services/actions.py`: `ActionService` resuelve perfil + ID en el catálogo y coordina los mismos controladores de teclado/macros, OBS, AFK y cancelación. No admite comandos del sistema ni macros arbitrarias enviadas por una vista.
- `app/services/validation.py`: validación común para catálogo, editor y ejecución.
- `frontend/assets/core/`: transporte HTTP, cliente de acciones, preferencias, feedback y utilidades como módulos ES nativos. `app.js` conserva renderizado, editor y arranque DECK.
- `/api/commands` mantiene payloads, defaults, respuestas y errores. El editor conserva revisión, backups y política de conflictos de Fase 1A.

Abre el panel desde su URL HTTP local, no haciendo doble clic en `index.html`: los módulos necesitan ser servidos por la app. Recarga las pestañas tras actualizar; HTML carga una única entrada `type="module"` y todos los módulos revalidan su caché. Se necesita un navegador actual con soporte de módulos ES.

Las cuatro claves de preferencias existentes no cambian. Perfil/página siguen siendo estado del cliente; no existe selección global en servidor ni sincronización automática entre dispositivos. En Fase 1B, pestañas del mismo navegador/origen compartían localStorage al recargar; Fase 2 añade navegación propia por pestaña usando sessionStorage. AFK, acciones sobre el PC y configuración editada siguen siendo compartidos.

El resultado histórico de Fase 1B fue **199 pruebas Python y 20 contratos JavaScript aprobados** y el de Fase 2 **216 pruebas Python y 42 contratos JavaScript aprobados**. Consulta el [informe de Fase 6A](docs/phase-6a-results.md) para el resultado actual. Ninguna suite equivale a pruebas en un celular real.

## Logs y modo debug

El backend registra inicio de acciones, simulaciones y errores sin mostrar la contraseña de OBS. Para diagnóstico temporal, edita `config/settings.json`:

```json
{
  "app": {
    "debug": true,
    "log_level": "DEBUG"
  }
}
```

También puedes iniciar con `.venv\Scripts\python.exe -m app.main --debug`. Debug aumenta el detalle de la consola, pero no envía trazas internas al navegador. Desactívalo al terminar el diagnóstico.

## Configuración inválida

- Un botón inválido ya no bloquea el panel completo: aparece deshabilitado con `CONFIG ERROR`.
- El monitor inferior muestra la ruta exacta, por ejemplo `profiles.default.pages.flight.buttons[2]`.
- Corrige ese objeto en `config/buttons.json` o desde **CONFIG** cuando conserve un ID único. Los IDs ausentes o duplicados deben corregirse manualmente. El archivo original no se reescribe automáticamente al detectar el problema.
- Errores estructurales que impiden saber dónde están perfiles o páginas —JSON mal cerrado, `profiles` vacío o páginas sin `buttons`— detienen la carga y aparecen como `Configuración inválida`.
- Puedes consultar el diagnóstico local en `http://localhost:8765/api/status` bajo `configuration`.

## Solución de problemas

- **El celular no conecta:** confirma que PC y celular estén en la misma WiFi y que no sea una red de invitados con aislamiento entre dispositivos. Usa exactamente la URL `CELULAR` mostrada por `start.bat`, conserva `http://` y `:8765`, desactiva temporalmente VPNs y comprueba que la red de Windows sea privada.
- **Puerto bloqueado u ocupado:** `start.bat` detiene el inicio si otro proceso ya escucha en `8765`. Ejecuta `netstat -ano | findstr :8765` para identificarlo. Cierra la otra instancia de NOVA DECK o cambia `PORT=8765` en `start.bat`; usa el mismo puerto en la regla privada del firewall y en la URL móvil.
- **Firewall bloquea el celular:** permite `.venv\Scripts\python.exe` únicamente en redes privadas. No crees una regla pública. Para separar firewall de otros problemas, prueba primero `http://localhost:8765` en el PC y después la URL móvil.
- **OBS no conecta:** abre OBS, activa **Herramientas → Configuración del servidor WebSocket**, revisa host `127.0.0.1`, puerto, contraseña y que `enabled` sea `true`. Los nombres de escenas, entradas y fuentes distinguen mayúsculas. OBS y NOVA DECK deben ejecutarse en la misma cuenta de Windows.
- **Las hotkeys no llegan al juego:** desactiva TEST MODE, deja Star Citizen enfocado, confirma el binding dentro del juego y ejecuta juego y NOVA DECK con el mismo nivel de privilegio. Si el juego está como administrador, una app sin elevar puede no poder enviarle teclas.
- **JSON de configuración inválido:** revisa comas, comillas, IDs duplicados y la ruta indicada por el monitor. Consulta `http://localhost:8765/api/status`; la sección `configuration` contiene el diagnóstico. Restaura un archivo desde `config/backups/` si la estructura completa quedó dañada.
- **Faltan dependencias:** ejecuta `update.bat`. Si continúa, elimina únicamente la carpeta `.venv` y vuelve a ejecutar `install.bat`.
- **`activate.bat` no se reconoce:** descarga la versión más reciente del repositorio y vuelve a ejecutar `install.bat`. El instalador reparará un `.venv` incompleto y nunca continuará instalando dependencias globalmente. Si Python de Microsoft Store no logra crear el entorno, instala Python 3.12 desde python.org con **Add python.exe to PATH** habilitado.
