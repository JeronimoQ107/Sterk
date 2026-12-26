# Arquitectura de Sterk

> Implementación revisada: **1.19.0, 2026-12-25**. Producto y decisiones: [project-context.md](project-context.md). Pendientes: [roadmap.md](roadmap.md). Flujo de desarrollo: [development-workflow.md](development-workflow.md).

## Implementación actual

```text
iPhone / navegador → PWA vanilla → capa storage → localStorage
                          └ solo al preguntar → servidor del asistente → API de Claude
```

La aplicación utiliza HTML/CSS y módulos ES de JavaScript, sin framework ni dependencias npm. El único servidor es el del asistente (`server/`, IA-01), que no guarda datos y tiene sus propias dependencias. `npm start` sirve la carpeta por HTTP y `npm test` ejecuta las pruebas con el runner de Node.

| Archivo o carpeta | Responsabilidad |
|---|---|
| `index.html`, `manifest.json`, `icons/` | Entrada, metadatos e instalación PWA. |
| `src/app.js` | Estado de UI, navegación, constructor, sesión, historial e interacciones. |
| `src/dashboard.js` | Vistas de Inicio (con la semana en curso, `weekStrip`), Ajustes y Progreso, gráfica SVG y tabla. |
| `src/data.js` | 60 ejercicios, grupos, categorías, alias, imágenes y compatibilidad con rutinas antiguas. |
| `src/storage.js` | Persistencia, normalización, migración, catálogo personalizado y respaldos. |
| `src/snapshots.js` | Copias automáticas de los datos en IndexedDB y su restauración (DATA-03). |
| `src/backup.js` | Cuándo recordar la copia y cómo entregarla: menú Compartir en pantallas táctiles o descarga (DATA-04). |
| `src/history-edit.js` | Hoja para corregir las series de un ejercicio guardado (HIST-01). |
| `src/units.js` | Unidad de peso elegida y conversión entre lo guardado (libras) y lo que se ve (LOAD-02). |
| `src/version.js` | `APP_VERSION`, mostrada en Ajustes y guardada en cada copia. |
| `src/sets.js` | Normalización y cálculos de series bilaterales o por lado. |
| `src/progress.js` | Filtros y cálculos de actividad, rendimiento, volumen, repeticiones y récords. |
| `src/weight-control.js`, `src/reps-control.js` | Ajuste por arrastre, rueda y teclado, conservando el control durante el gesto. |
| `src/weight-picker.js`, `src/reps-picker.js` | Diálogos de entrada manual con validación. |
| `src/format.js` | Escape de HTML y formato de números y fechas (`es-CO`, separador de miles), compartido por todas las vistas (TECH-03). |
| `src/icons.js`, `src/styles.css` | Iconos SVG (Phosphor; las pestañas con trazo y relleno, el resto con un solo dibujo) y presentación mobile-first: escala tipográfica, componentes `ui-*` y animaciones en CSS. |
| `src/motion.js` | Actualización de la pantalla sin reconstruirla (`paint`), cambios de vista animados (`transition`) y animaciones puntuales (UI-03). |
| `src/sheet.js` | Hojas inferiores, confirmaciones y avisos propios en lugar de `confirm()` y `alert()` (UX-04). |
| `src/progress-chart.js` | Recorrido táctil de la gráfica de Progreso y transformación de la línea. |
| `src/training-summary.js` | Resumen de entrenamientos para el asistente: tendencias, estancamientos, equilibrio por grupo y preguntas sugeridas (IA-01). |
| `src/assistant-client.js` | Dirección del servidor, elección de Haiku o Sonnet, envío, lectura de la respuesta por partes y mensajes de error. |
| `src/assistant.js` | Pantalla del chat, conversaciones, perfil, gasto y sección de Ajustes; guarda o aplica una propuesta cuando la persona toca su botón. |
| `src/assistant-cards.js` | Lectura de las propuestas del asistente y sus tarjetas (IA-02). |
| `src/routines.js` | Reglas sin interfaz: propuesta → rutina, rutina → sesión, subida de peso, día que toca y cambios en la sesión en curso (UX-01, IA-02). |
| `src/routine-view.js` | Rutinas en Inicio, en el constructor y en su propia pantalla. |
| `server/` | Cloudflare Worker que guarda la clave de Claude ([server/README.md](../server/README.md)). |
| `assets/fonts/` | Archivo (SIL OFL), variable en peso y ancho. Las licencias de la fuente y los iconos están en `docs/licencias/`. |
| `assets/exercises/` | Imágenes del catálogo (`<ejercicio>.webp`, con el identificador del ejercicio; 57 de 60) y animaciones de la técnica en MP4, una por modo de color (`<ejercicio>-claro.mp4`, `<ejercicio>-oscuro.mp4`). Todas se renderizan con un modelo de Blender que se guarda fuera del repositorio. |
| `service-worker.js` | Caché del shell y recursos offline. |
| `tests/`, `scripts/` | Pruebas con almacenamiento/DOM simulados, servidor local y `ilustraciones.mjs`, que escribe en `service-worker.js` las huellas de las ilustraciones. `tests/fixtures/` contiene estados sintéticos escritos con el código de cada versión que cambió el formato, de V0 a 1.17.0 (QA-03). |
| `.github/workflows/pruebas.yml` | Ejecuta las pruebas de la app y del servidor en cada cambio de `main` y en cada propuesta (QA-02). Solo lee el repositorio. |

La UI consume la API pública de `storage`; no accede directamente a las claves de `localStorage`.

`app.js` sigue generando el HTML completo de cada vista, pero desde 1.11.0 `paint()` lo compara con lo que hay en pantalla y cambia solo lo distinto: los elementos que siguen existiendo conservan foco, desplazamiento y transiciones CSS (la marca de una serie, el avance, el indicador de un filtro). `data-key` identifica filas que se añaden, quitan o reordenan y bloques que deben sustituirse enteros (el cuerpo del ejercicio, al cambiar de ejercicio); `data-enter` marca las filas que, al añadirse o quitarse, deslizan lo que tienen debajo; `data-roll`, un número; `data-keep` protege un contenido que gestiona el código (el vídeo de la técnica). Al cambiar de vista se reemplaza todo, dentro de una View Transition si el navegador la admite (Safari 18 o posterior); si no, al instante. Los datos se guardan siempre antes de animar. Solo se animan `transform` y `opacity`: un plegado (`ui-fold` con `ui-fold-in`) o la línea de la gráfica (`chart-reveal`) se descubren moviendo un recorte y su interior en sentidos opuestos, sin cambiar alturas ni redibujar; el punto activo y la guía de la gráfica son elementos aparte del SVG.

Las hojas (`<dialog>`) viven en `document.body`; las del menú y la selección reenvían sus toques a `handleClick`. `ask()` recibe la acción como función y solo la ejecuta al aceptar. Los cálculos de series y progreso están separados, pero `app.js` todavía reúne estado, vistas e interacciones. La organización en carpetas adicionales es una refactorización futura.

## Datos y compatibilidad

`storage` conserva cinco conjuntos bajo claves `sterk:v1:*`: entradas, sesión activa, sesiones finalizadas, ajustes y ejercicios personalizados. Lee el historial `gym-tracker:v0:workout-entries` para migrarlo cuando la clave de entradas V1 está ausente; un error al leerla no cuenta como ausencia.

### Claves ilegibles (DATA-02, desde 1.7.4)

Cada lectura distingue tres casos: clave ausente, clave legible y clave ilegible (error de `getItem`, JSON inválido o un formato que no se puede normalizar, como una lista con `null`). Las lecturas para mostrar datos devuelven el valor por defecto y registran el problema; nunca escriben.

- Toda escritura pasa por `commit`, que vuelve a leer cada clave afectada y lanza `StorageReadError` sin escribir nada si alguna es ilegible. Esto incluye guardar o borrar la sesión activa, restaurar un respaldo y borrar todos los datos: el valor original se conserva hasta que vuelva a leerse correctamente.
- Las operaciones que modifican varias claves (cambio de fecha, corrección o eliminación de un entrenamiento, importación) leen todo antes de escribir y escriben juntas. Si una escritura falla, se restaura el texto original de todas las claves de la operación.
- `storage.checkData()` revisa todas las claves; `storage.getStorageProblems()` devuelve los problemas detectados en las últimas lecturas. La interfaz muestra un aviso permanente con las claves afectadas y un botón para exportar, y un `alert` cuando una acción queda bloqueada.
- Si hay claves ilegibles, la exportación añade `unreadableData` con su texto original para recuperarlo a mano. La importación ignora ese campo.

### Copias automáticas (DATA-03, desde 1.7.5)

- Al cargar `storage.js` se guarda en memoria el texto exacto de todas las claves `sterk:v1:*` y del historial V0, antes de la migración V0 y de cualquier escritura de la app.
- Tras el primer render, `snapshots.js` guarda ese texto en IndexedDB (`sterk-snapshots`) si aún no existe una copia de la versión actual. No se crea si alguna clave no se pudo leer (DATA-02) ni si no hay datos; en ese caso se reintenta en el siguiente arranque.
- Se usa IndexedDB y no `localStorage` para no consumir el límite de unos 5 MB de Safari: si `localStorage` se llenara, fallaría guardar entrenamientos. Cada copia ocupa lo mismo que los datos y se conservan como máximo cuatro (tres de versión y una previa a restaurar).
- Restaurar valida la copia, guarda antes una copia de los datos actuales para poder deshacerlo y reemplaza todas las claves con el texto exacto de la copia (las ausentes se eliminan) mediante `commitRaw`, con la misma protección de DATA-02: no reemplaza datos ilegibles y revierte si una escritura falla.
- Las copias viven en el mismo dispositivo: se pierden al borrar la app y no sustituyen exportar. "Borrar todos los datos" no las elimina.
- Al iniciar se llama a `navigator.storage.persist()` si existe, para pedir que el navegador no desaloje los datos.

Una entrada identifica sesión, ejercicio, grupo muscular y categoría, e incluye series y totales derivados. Se conservan campos antiguos como `weight`, `reps`, `completedSets` y `trackingMode` para compatibilidad. Las entradas actuales se guardan con `trackingMode: "set"`; el ajuste legado puede seguir indicando `"exercise"`, pero la UI siempre ofrece marcado por serie y ya no muestra un selector de modo.

```js
// Serie bilateral
{ weight, reps, completed }

// Serie por lado
{ sides: { left: { weight, reps, completed }, right: { weight, reps, completed } }, completed }
```

En una serie por lado, el estado agregado `completed` indica que ambos lados están completos. Los totales de peso × repeticiones y repeticiones suman solo las partes marcadas. Cuenta como hecha la parte marcada con repeticiones positivas (`countsPart`), y una pareja es una serie si cuenta al menos un lado (`countsSet`); esta regla se usa en la pantalla de ejercicio, la columna Anterior, el resumen final, Inicio, Historial y Progreso (MET-01). Una serie de cero repeticiones se guarda y se ve en el detalle, pero no cuenta. El `setCount` guardado en cada entrada conserva su significado anterior (series con algo marcado) para no reescribir datos; la interfaz no lo usa. Los registros antiguos siguen sin lado asignado.

El peso se presenta en la unidad elegida, con ajuste directo de 2,5 y entrada decimal manual. Las repeticiones tienen control equivalente en pasos de una unidad y entrada manual de enteros de 0 a 999. `EXERCISE_IMAGES` relaciona identificadores con imágenes opcionales sin cambiar los entrenamientos guardados (Pec Deck, Barbell Squat, Bench Press, Romanian Deadlift, Leg Extension, Lat Pulldown, T-Bar Row, Overhead Triceps Extension, Shoulder Press, Biceps Curl, Barbell Row, Pull-Up y Leg Press). `EXERCISE_ANIMATIONS` relaciona identificadores con su animación clara y oscura: un vídeo no puede ser transparente en Safari, así que cada uno lleva el fondo de las listas (`--surface`) de su modo. La pantalla de ejercicio la muestra en una fila plegable «Ver técnica», cerrada por defecto; su estado vive solo en memoria y el vídeo se conserva entre renderizados para no reiniciarse con cada toque. Con movimiento reducido no arranca solo y muestra controles.

## Ciclo de la sesión

- La sesión activa contiene identificador, fechas, categorías, índice de navegación y borradores con estados `pending`, `registered` o `skipped`.
- Los cambios de valores, series, marcado y navegación se guardan inmediatamente. Si se edita un ejercicio registrado, vuelve a pendiente hasta que se vuelva a registrar.
- Se puede añadir, crear, quitar o reordenar ejercicios conservando el identificador y el cronómetro. Una sesión vacía sigue siendo recuperable.
- Registrar un ejercicio exige al menos una serie o lado marcado. Al marcar la última parte, se registra automáticamente si todas las partes tienen repeticiones positivas y se pasa al siguiente pendiente. El registro es inmediato; desde 1.11.0 el paso al siguiente espera 0,6 s para que se vea la marca y se cancela si entretanto se edita, se cambia de ejercicio, se desliza un valor o se abre una hoja. Desde 1.8.0 no hay botón "Registrar ejercicio": salir de un ejercicio pendiente con algo marcado (cambiar de ejercicio, volver a Inicio, añadir ejercicios o finalizar) lo registra (`commitCurrentExercise`); sin nada marcado sigue pendiente. El entrenamiento permanece abierto.
- La pantalla de ejercicio (UX-02) es una lista con columnas Serie · Anterior · lb o kg · Reps · ✓; "Anterior" muestra la misma serie y lado del último registro. Las acciones de sesión y de ejercicio (añadir, editar, por lado, copiar, eliminar serie, omitir, finalizar) están en el menú `⋯`. Al deslizar, el campo se abre y muestra los valores vecinos; si la pantalla cambia a mitad del gesto, el gesto se descarta para no escribir en otro ejercicio.
- La finalización es explícita y exige resolver los ejercicios pendientes. Guarda resumen y duración y compara el entrenamiento (MET-03): el volumen, con la sesión anterior de la misma categoría y solo en los ejercicios que están en las dos (`sharedVolume`); cada ejercicio, con su última vez, por su mejor serie (`compareEntries`). Con el mismo peso se comparan las repeticiones; con las mismas repeticiones, el peso; si cambian los dos, el rendimiento estimado, y menos de un 1 % cuenta como parecido.
- `clockStartedAt` conserva el inicio real del cronómetro; `startedAt` representa la fecha histórica. Cambiar la fecha modifica también las entradas asociadas y conserva la duración.

El historial combina las sesiones finalizadas y registros antiguos sin sesión finalizada (los totales que falten en sesiones con el formato antiguo se calculan de sus entradas al mostrarlas, sin reescribirlas; HIST-03; el número de series se calcula siempre así; MET-01), excluyendo la sesión activa. Los registros sin `sessionId` (historial V0) se agrupan por categoría y fecha y se muestran siempre, haya o no sesión activa (HIST-02, desde 1.7.5); Inicio, Ajustes y Progreso usan esa misma lista. La interfaz permite cambiar la fecha, corregir las series, quitar un ejercicio o eliminar el entrenamiento.

`storage.updateHistoryEntry` (HIST-01) cambia un registro y los totales de su sesión en una sola operación. Solo recalcula los totales que la sesión ya guardaba, así que una sesión con el formato antiguo no gana campos; quitar el único ejercicio elimina la sesión, y la sesión en curso se rechaza. Récords, gráficas, «Anterior» y rutinas se calculan de los registros y se corrigen solos.

### Libras o kilogramos (LOAD-02, desde 1.19.0)

- **Qué se guarda.** Los pesos, las subidas de las rutinas y el volumen se guardan siempre en libras, como en todas las versiones. La elección es la preferencia opcional `weightUnit` (`"lb"` o `"kg"`) de `sterk:v1:settings`; si falta o no se conoce, son libras. Cambiarla no escribe nada más y no hay migración. Una copia restaurada trae su propia preferencia.
- **Conversión.** `fromPounds` y `toPounds` (`units.js`) guardan nueve decimales, así que 60 kg vuelve a leerse como 60 y 135 lb vistas en kilos siguen siendo 135. `draw` (`app.js`) aplica la preferencia antes de cada dibujo.
- **Qué se ve.** Lo escrito en esa unidad, completo; lo convertido, con dos decimales (61,23 kg), y el volumen convertido, entero. Guardar una hoja sin tocar un peso convertido conserva el original.
- **Controles.** El paso es 2,5 en ambas unidades. Un peso convertido salta al múltiplo de 2,5 más cercano (61,23 → 62,5 o 60). La subida de una rutina se ajusta a un salto que exista: 5 lb son 2,5 kg. Un ejercicio nuevo empieza en 25 lb o 10 kg.
- **Comparaciones.** Dos pesos a menos de 0,02 lb son el mismo (`sameWeight`): escribir 61,23 kg donde antes había 135 lb no es una mejora ni un retroceso.
- **Asistente.** La app envía el resumen en la unidad elegida y `unit: "kg"` cuando no son libras. El servidor responde entonces con `peso_kg` y `subir_kg` en vez de `peso_lb` y `subir_lb`. Cada propuesta guarda la unidad de su pregunta y la app ignora un peso en el campo de la otra: con un servidor sin actualizar, en kilos, las propuestas llegan sin peso, nunca con uno equivocado.

### Peso del cuerpo (LOAD-01, desde 1.19.0)

`isBodyweight` (`data.js`) reconoce Pull-Up, Chin-Up, Chest Dip y Push-Up por su identificador, y los ejercicios propios por el campo opcional `bodyweight`, que se copia a la entrada. En ellos el peso guardado es **el añadido**: el formato no cambia y los registros anteriores se leen igual. Empiezan en 0 y se muestran como `× 12` o `+25 × 8`. Como no se conoce el peso de la persona, Progreso muestra solo repeticiones (igual que en cualquier ejercicio sin ninguna carga) y la comparación al terminar no estima: mejora quien iguala todo lo anterior y además hace algo que ninguna serie alcanzaba; ganar en peso y perder en repeticiones se muestra como «Otra carga». Las unidades siguen siendo libras.

## Progreso

Los periodos de 30/90 días incluyen hoy y los 29/89 días de calendario anteriores, según la zona horaria del dispositivo. Los días activos se deduplican por fecha local. El resumen cuenta sesiones y días sin exigir repeticiones positivas; el conteo de series y las métricas por ejercicio usan partes marcadas con repeticiones mayores que cero.

Se genera una observación por sesión, ejercicio y tipo de registro: sin lado asignado, izquierdo o derecho. Conserva mejor serie por rendimiento, carga máxima, repeticiones máximas, volumen, repeticiones totales y series. El rendimiento usa Epley (`peso × (1 + repeticiones / 30)`), con el peso real para una repetición: es una estimación comparativa.

La gráfica alterna rendimiento, volumen o repeticiones; compara las dos últimas observaciones del periodo y los récords respetan ese filtro. Una sola observación no muestra tendencia. El eje vertical cubre el rango de los datos con entre tres y cinco marcas enteras (`chartScale`), no empieza en 0, y el rendimiento estimado se muestra sin decimales; los cálculos conservan el valor exacto. Las fórmulas y límites se explican en un diálogo de ayuda.

## Rutinas (UX-01, desde 1.15.0)

- `sterk:v1:routines` guarda una lista de `{ id, name, createdAt, updatedAt, days: [{ id, name, exercises }] }`. El `id` del día es opcional (las rutinas de 1.15.0 a 1.17.0 no lo tienen) y se añade al editarla. Cada ejercicio lleva `exerciseId`, series, rango de repeticiones, `weight`, `step` (cuánto subir) y `since` (desde cuándo vale ese peso). Está en `KEYS`: entra en respaldos, copias automáticas y la protección de DATA-02.
- El peso de la rutina sirve para empezar. Si hay un registro posterior a `since`, se usan los valores de ese registro, dentro del rango de repeticiones. Si en él se completaron todas las series previstas con el máximo de repeticiones, se suma `step` y se vuelve al mínimo.
- La sesión que sale de una rutina lleva `plan: { id, day, dayId }`, que se copia a la sesión finalizada. El día que toca se deduce del último entrenamiento con ese `plan`, así que borrar uno lo corrige. `dayId` manda sobre `day`: los días se pueden quitar, y la posición dejaría de señalar el mismo. Los días sin ejercicios se saltan. Son campos nuevos y opcionales; no se usan los nombres `routine` ni `routineId`, que pertenecen al formato antiguo.
- Desde 1.19.0 se crean también a mano o a partir de un entrenamiento guardado, con hasta 7 días y 15 ejercicios por día. Añadir ejercicios reutiliza el constructor (`state.builderFor`), sin crear una sesión. Repetir un entrenamiento crea una sesión nueva con los últimos valores de cada ejercicio y nada marcado.
- Al dibujar una rutina, el historial se lee una vez y no por ejercicio (TECH-01).
- Un ejercicio de la sesión puede llevar `target` (series, rango y subida), que la pantalla muestra como objetivo.
- Los respaldos siguen siendo V4, con el campo nuevo `routines`. Una versión anterior lo ignora. Al restaurar un respaldo o una copia automática sin ese campo, las rutinas actuales se conservan: que falte no significa que no hubiera.

## Asistente (IA-01, desde 1.14.0; IA-02, desde 1.15.0)

- **Dónde se abre (UI-05).** Es una pestaña si está activado. Desde `exercise`, `complete` o `routine` (`ASSISTANT_BACK` en `app.js`) es una pantalla con volver; `state.assistantFrom` guarda el origen. `screen()` sin argumentos dibuja la pestaña y con ellos, la pantalla.
- **Qué viaja.** Cada pregunta envía el resumen de `trainingSummary`, las ocho últimas preguntas con respuesta y la nueva. No se envía nada antes de preguntar. El servidor no guarda ni registra el contenido.
- **Entrenamiento en curso.** Cambia con cada serie, así que no va en el resumen: `liveText` lo envía aparte (`now`), junto a la última pregunta, para no perder la caché del resto.
- **Propuestas (IA-02).** El modelo tiene tres herramientas, definidas en `server/src/tools.js`: `proponer_plan`, `ajustar_entrenamiento` y `guardar_perfil`, como mucho una por respuesta. No se ejecutan en el servidor ni hay una segunda llamada: la app recibe los datos, los comprueba y los muestra en una tarjeta. Una propuesta cortada o que no se entiende se descarta con un aviso.
- **Qué se comprueba.** Los nombres se buscan en el catálogo; los que no están no se añaden, salvo que la persona haya pedido ese ejercicio por su nombre (`grupo_nuevo`), y entonces se crean al aceptar. Los números se ajustan a límites y a pasos de 2,5 lb o 0,25 kg. Los cambios en la sesión respetan las series marcadas y los ejercicios registrados.
- **Deshacer.** Aplicar cambios o actualizar una rutina guarda en memoria lo anterior. Solo se ofrece deshacer si nadie lo ha vuelto a tocar, para no borrar series nuevas.
- **Memoria de lo propuesto.** Cada propuesta vuelve al modelo con lo que se hizo con ella (guardada, empezada, aplicada, deshecha o pendiente).
- **Compatibilidad.** La app envía `actions: true`. Sin ese campo (1.14.0) el servidor responde como antes, solo con texto. `TEXT_PROMPT` se puede retirar cuando nadie use esa versión.
- **Quién calcula.** Sterk, con `progress.js` y `countsSet`/`countsPart` (MET-01). El modelo recibe cifras y conclusiones ya hechas, y sus instrucciones le prohíben calcular o suponer datos. El texto es idéntico durante el mismo día si los datos no cambian, así que la caché de Claude lo cobra al 10 % (Haiku) o al 5 % (Sonnet) en las preguntas de los cinco minutos siguientes.
- **Modelos.** La app envía `kind` (`chat` o `routine`) y el servidor elige modelo y límites. Las rutinas activan el reintento automático de la API si un filtro de seguridad las rechaza por error (`fallbacks`); Haiku no lo admite.
- **Respuesta.** El Worker pasa los eventos SSE de Claude sin procesarlos: casi no usa CPU (el plan gratuito permite 10 ms) y detener la respuesta también la corta en Claude. La app muestra solo texto con formato básico; nunca interpreta HTML del modelo.
- **Datos locales.** `sterk:v1:assistant-code` (texto simple), `assistant-chat` (conversación actual, 20 preguntas como máximo), `assistant-history` (las diez anteriores, hasta 150.000 caracteres) y `assistant-usage` (preguntas y gasto aproximado del mes) están fuera de `KEYS`: no entran en respaldos ni en copias automáticas y "Borrar todos los datos" los elimina. Son la excepción a DATA-02: una conversación ilegible se descarta, porque no es un dato de entrenamiento. El perfil va en `settings.assistantProfile` y sí se respalda.
- **Acceso.** El servidor acepta solo los orígenes de `ALLOWED_ORIGINS` y un código de al menos 16 caracteres, y rechaza peticiones mal formadas o demasiado grandes antes de llamar a Claude. El límite de gasto real se pone en la consola de Claude.

## Respaldos y PWA

`settings.lastBackupAt` y `settings.backupSnoozedAt` (DATA-04, opcionales) guardan la fecha de la última copia exportada o restaurada en ese dispositivo y la del último «más adelante». Inicio lo recuerda con 3 entrenamientos si nunca se anotó una copia, y después con 12 entrenamientos nuevos o a los 30 días; posponerlo lo oculta una semana. Cerrar el menú Compartir no cuenta como copia.

La exportación JSON V4 incluye entradas, sesiones finalizadas, sesión activa, ajustes, ejercicios personalizados y, desde 1.15.0, rutinas. Se aceptan versiones V1–V4 y se normalizan sus datos. Importar valida primero el contenido completo del respaldo (entradas, series y lados, sesiones, preferencias, sesión en curso y ejercicios propios) y lanza `InvalidBackupError` sin escribir nada si una sección está dañada; cada valor preparado debe superar además la comprobación de lectura, para no dejar claves ilegibles (DATA-01). Esa validación solo se aplica a los respaldos; los datos guardados se leen como antes. Después se bloquea si alguna clave local es ilegible y restaura los datos anteriores si una escritura falla, avisando si esa restauración tampoco fue posible. Ajustes valida el archivo antes de pedir confirmación.

El manifiesto incluye iconos PNG de 192/512 px e iOS usa uno de 180 px. El service worker precarga el shell y las ilustraciones pidiendo cada archivo a la red con `cache: "reload"`; si uno falla, la instalación falla y sigue la versión anterior. El shell va en la caché de cada versión (`sterk-v…`) y responde solo desde ella (HTML incluido), así que todos los archivos de una carga pertenecen a la misma versión. Las ilustraciones de `assets/exercises/` (22,6 MB) van en una caché común, `sterk-media`, guardadas con la huella de su contenido (`<archivo>?v=<huella>`, PWA-03): una versión nueva descarga solo las que cambian, copia las que ya estén en la caché de una versión anterior, comprueba la huella de todas antes de guardarlas y, si se corta, conserva lo descargado y sigue desde ahí en el siguiente intento. Cada versión pide sus propias huellas, así que la anterior no ve ilustraciones nuevas. Al activarse borra las cachés de versiones anteriores de Sterk y las ilustraciones que ya no usa. Sin conexión, una navegación abre `index.html` guardado; un recurso ausente devuelve error. Safari pide los vídeos por rangos y no reproduce uno que reciba entero, así que una petición con `Range` se responde desde la caché con el trozo pedido (206). La lista de ilustraciones con sus huellas (`MEDIA`, en `service-worker.js`) se genera con `npm run ilustraciones`. `npm test` comprueba que `CACHE_NAME` coincide con `package.json` y `APP_VERSION` y que el precaché lista exactamente los archivos de `src/`, `icons/` y `assets/exercises/`, estos últimos con su huella al día.

## Limitaciones verificadas y pendientes

Estos comportamientos **siguen presentes** y se rastrean en [roadmap.md](roadmap.md):

- Si se publica un cambio de código sin subir la versión, el teléfono sigue con la versión anterior completa: no se mezclan archivos, pero tampoco llega la actualización.
- Las pruebas automatizadas simulan almacenamiento y DOM; no sustituyen validar Safari, instalación, modo avión, reanudación, actualización y accesibilidad en un iPhone físico.

## Evolución propuesta — no implementada

```text
PWA → IndexedDB con migración segura → sincronización opcional → base remota
```

IndexedDB, un backend para los datos, autenticación, sincronización y exportación CSV/XLSX siguen pendientes de decisión e implementación. La intención es conservar las reglas de dominio y la API de persistencia al sustituir `localStorage`. Las propuestas de refactorización o nuevas funcionalidades se priorizan en el roadmap antes de desarrollarlas.
