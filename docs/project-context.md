# Sterk — contexto del proyecto

> Contexto de producto y decisiones duraderas. Estado revisado: **1.7.3, 2026-10-08**. Actualizar cuando cambien el alcance o las decisiones; los pendientes viven en [roadmap.md](roadmap.md).

## Visión y prioridades

Sterk es una aplicación personal para registrar el progreso en el gimnasio desde un iPhone con la menor fricción posible. Es una PWA instalable mediante **Añadir a pantalla de inicio**.

Desde noviembre de 2026, varias personas cercanas la prueban instalada en sus iPhone. Sus datos solo existen en sus dispositivos, así que ninguna actualización puede ponerlos en riesgo; las reglas están en [AGENTS.md](../AGENTS.md#datos-de-quienes-prueban-la-app).

1. Minimizar toques y escritura y facilitar el uso con una mano.
2. Mostrar el entrenamiento anterior y registrar peso y repeticiones por serie.
3. Recuperar una sesión interrumpida y conservar el historial y sus respaldos.
4. Mantener una arquitectura local-first; añadir sincronización solo cuando aporte valor.
5. Evitar servicios de pago cuando exista una alternativa gratuita razonable.
6. Considerar Excel como exportación opcional para análisis, sin convertirlo en base de datos.

## Estado implementado — 1.19.0

- HTML, CSS y JavaScript vanilla, sin frameworks ni backend. Persistencia mediante una capa `storage` sobre `localStorage`.
- Catálogo de **60 ejercicios predeterminados**, búsqueda por nombres y alias en español e inglés sin distinguir acentos, grupos musculares y categorías Push/Pull/Legs. Se pueden crear y archivar ejercicios personalizados.
- Ilustraciones: **57 de los 60 ejercicios** del catálogo (1.17.0). Triceps Extension, Leg Curl y Calf Raise, nombres genéricos sin una variante concreta, y los ejercicios personalizados muestran un icono.
- Las 57 tienen además una animación de la técnica en la pantalla del ejercicio («Ver técnica», plegada por defecto): los músculos que trabajan se colorean a medida que avanza el movimiento y quedan en azul completo en el punto de más esfuerzo. Las ilustraciones salen de Blender, con un cuerpo anatómico propio que se guarda fuera del repositorio, y citan BodyParts3D y Z-Anatomy (CC BY-SA) en Ajustes.
- Sesiones construidas mediante selección y orden libre. Durante la sesión se pueden añadir, crear, quitar y reordenar ejercicios, navegar entre ellos y omitir o recuperar pendientes.
- **Registro por serie obligatorio**: marcado independiente y peso/repeticiones por serie. El selector de modo se eliminó; los campos históricos `trackingMode` se conservan por compatibilidad, pero no permiten desactivar los checks.
- Registro opcional por lado, con valores y marcado independientes para izquierda/derecha. Copiar valores no marca automáticamente el lado de destino. Los registros anteriores permanecen sin lado asignado.
- Controles de peso y repeticiones por deslizamiento y entrada manual. El peso se ve en libras o kilogramos, según se elija en Ajustes, con pasos de 2,5 (LOAD-02); las repeticiones admiten enteros de 0 a 999.
- Referencia al entrenamiento anterior, persistencia de la sesión activa y duración automática. Completar todas las series válidas registra el ejercicio, y salir de un ejercicio con alguna serie marcada también lo registra; el entrenamiento se termina mediante una acción explícita.
- Interfaz con paleta azul cobalto sobre carbón, en claro y oscuro según el sistema. Desde 1.11.0 (UI-03), fuente Archivo en títulos y números, iconos Phosphor, barras flotantes, animaciones propias y confirmaciones en hojas inferiores. Todas las pantallas siguen la dirección "iOS nativo" de [design-principles.md](design-principles.md): títulos grandes, listas agrupadas, sin etiquetas en mayúsculas ni textos de relleno. Icono: mancuerna blanca sobre cobalto.
- Historial por entrenamiento con detalles, cambio de fecha, corrección de series (HIST-01) y eliminación. Un entrenamiento se puede repetir o guardar como rutina (UX-01).
- Al terminar, cada ejercicio se compara con su última vez; hacer más ejercicios no cuenta como mejorar (MET-03).
- Los ejercicios con el peso del cuerpo anotan solo el peso añadido (LOAD-01).
- Inicio con la semana en curso, el día que toca con sus ejercicios y pesos, y los últimos entrenamientos (UI-05, 1.16.0); el ejercicio muestra debajo sus cuatro últimas sesiones. Progreso con periodos de 30/90 días o todo el historial, actividad, rendimiento estimado, volumen, repeticiones, récords del periodo y series por grupo muscular.
- Respaldo JSON **V4**, importación compatible con V1–V4 y migración del historial V0. Una clave ilegible se conserva sin sobrescribirla y la app avisa (DATA-02); un respaldo dañado se rechaza antes de escribir y los datos anteriores no cambian (DATA-01). Al abrir cada versión nueva se guarda una copia automática en el dispositivo; Ajustes conserva las tres últimas y permite restaurarlas y deshacer la restauración (DATA-03). Inicio recuerda exportar cuando hay entrenamientos que ninguna copia tiene, y en el iPhone la copia se guarda con el menú Compartir (DATA-04).
- Rutinas guardadas (UX-01, 1.15.0): se crean a mano, desde un entrenamiento guardado o con el asistente, y se usan sin él. Inicio propone el día que toca, y el peso sube cuando la vez anterior se completaron todas las series. Se pueden editar los días, su orden, sus ejercicios y los objetivos (1.19.0).
- Asistente con Claude dentro de la app (IA-01, 1.14.0): chat que responde a partir de un resumen de los entrenamientos calculado por Sterk, que solo se envía cuando se le pregunta. Desde 1.15.0 (IA-02) prepara entrenamientos, rutinas, cambios en el entrenamiento en curso y datos del perfil; nada cambia hasta que la persona toca el botón. Desde 1.16.0 es una pestaña más de la barra; también se puede abrir durante un ejercicio y al terminar. Ajustes muestra el gasto aproximado del mes. La app y su servidor en Cloudflare están publicados desde el 2026-12-23. Se activa en Ajustes con un código de acceso. El usuario confirmó que las respuestas de la 1.14.0 funcionan; **las propuestas de la 1.15.0 solo se han probado con respuestas simuladas**.
- PWA con manifiesto, iconos y service worker para recursos offline. La validación completa en un iPhone físico sigue pendiente.

## Reglas de producto

- La categoría prevista se deriva de la selección; la categoría final se deriva de los ejercicios registrados.
- La sesión activa debe conservarse al cerrar, recargar o bloquear el teléfono. El historial usado por Progreso excluye esa sesión.
- Registrar u omitir el último ejercicio no cierra el entrenamiento. Para finalizar hay que registrar, omitir o quitar los ejercicios pendientes.
- La fecha histórica y el comienzo real del cronómetro son conceptos distintos: cambiar la fecha no debe inflar la duración.
- El rendimiento es una estimación comparativa basada en peso y repeticiones, no una medición real de 1RM.
- Un dato guardado que no se puede leer nunca se sobrescribe, ni siquiera al restaurar una copia o borrar todos los datos (decisión del 2026-11-16, DATA-02). La app avisa y ofrece exportar; recuperar ese dato requiere revisarlo fuera de la app.
- Las discrepancias entre métricas y los riesgos de persistencia están documentados en [architecture.md](architecture.md) y [roadmap.md](roadmap.md). No se consideran resueltos por esta actualización documental.

## Fuera de alcance actual

Backend para los datos, autenticación, sincronización remota, Microsoft Graph, OneDrive, temporizadores manuales de ejercicio o descanso, RIR/RPE, velocidad de ejecución y analítica predictiva avanzada permanecen pospuestos. El único servidor es el del asistente (IA-01), que no guarda datos. IndexedDB y la exportación CSV/XLSX son posibilidades futuras, no componentes implementados.

Las propuestas pendientes del roadmap **no constituyen aprobación para implementarlas**. Su prioridad y estado se consultan en el roadmap.

## Organización del desarrollo

El contexto compartido reside en archivos versionados: `AGENTS.md` orienta el trabajo, este documento conserva producto y decisiones, `architecture.md` describe la implementación y `roadmap.md` concentra pendientes. El flujo operativo está en [development-workflow.md](development-workflow.md).

Una mejora puede afectar varias carpetas y seguir siendo un solo objetivo. Se utiliza un worktree por objetivo cuando aporte aislamiento; crear otro chat no sustituye la actualización de documentos ni la integración de código. Se conserva la estructura actual de la PWA y se pospone mover módulos hasta que una necesidad concreta lo justifique.

## Registro de decisiones

| Fecha | Decisión | Estado |
|---|---|---|
| 2026-09-02 | Construir Sterk como PWA vanilla y usar `localStorage` detrás de una abstracción sustituible. | Vigente |
| 2026-09-02 | Posponer backend, autenticación, Microsoft Graph y Excel; adoptar el nombre Sterk. | Vigente |
| 2026-09-02 | Añadir recuperación de sesión, historial básico y respaldo JSON en V1. | Implementada |
| 2026-09-02 | Ofrecer registro por ejercicio y por serie. | Histórica; el selector se retiró y el registro actual es por serie |
| 2026-09-03 | Medir la duración automáticamente, permitir peso por serie y agrupar el historial por sesión. | Implementada |
| 2026-09-03 | Construir sesiones libremente desde un catálogo clasificado. | Implementada |
| 2026-09-03 | Mantener Excel fuera del camino crítico y como posible exportación. | Vigente |
| 2026-10-08 | Organizar el desarrollo con `AGENTS.md`, documentos versionados y worktrees por objetivo cuando aporten aislamiento, conservando por ahora la estructura del código. | Aprobada |
| 2026-11-16 | Con personas probando la app, preservar sus datos locales en cada actualización tiene prioridad sobre las mejoras de funcionalidad. | Vigente |
| 2026-11-16 | Trabajar también con Claude Code: `CLAUDE.md` importa `AGENTS.md` para compartir las mismas instrucciones. | Vigente |
| 2026-11-19 | Rediseñar la interfaz con aspecto de iOS nativo y una paleta índigo azulado sobre carbón en lugar del verde lima, empezando por la pantalla de ejercicio. Reglas en [design-principles.md](design-principles.md). | Implementada en 1.8.0; el color cambió en 1.8.1 |
| 2026-11-19 | Sustituir el índigo azulado por azul cobalto, tras comparar cinco azules más eléctricos. | Vigente |
| 2026-11-19 | Ilustraciones de ejercicios sin modelos de pago: Blender, humano de MakeHuman (CC0) y el atlas anatómico Z-Anatomy (CC BY-SA 4.0, basado en BodyParts3D) como base de músculos para todos los ejercicios. Las ilustraciones derivadas citan "BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan" y "Z-Anatomy - The libre 3D atlas of anatomy - CC-BY-SA 4.0" y se comparten con licencia CC BY-SA 4.0; los créditos aparecen en Ajustes (VIS-01). | Vigente |
| 2026-11-24 | Una serie o lado marcado con 0 repeticiones se guarda, pero no cuenta en ningún sitio (MET-01). | Implementada en 1.9.3 |
| 2026-11-24 | Interfaz premium (UI-03): fuente Archivo e iconos Phosphor copiados en el repositorio, animaciones sin librerías, barras flotantes (pestañas solo con iconos) y confirmaciones propias. Se conservan la paleta y la dirección iOS nativo. Aprobada con una maqueta antes de tocar el código. | Implementada en 1.11.0 |
| 2026-11-24 | En el repositorio, solo las imágenes y animaciones ya renderizadas (`assets/exercises/`). Los archivos del modelo (`.blend`, scripts, atlas y documentación) se guardan en el PC, en la carpeta `Sterk-modelo`, con su propio historial de Git local. | Vigente |
| 2026-12-23 | Añadir un asistente con Claude integrado en Sterk, sin salir de la app (IA-01). La suscripción de Claude no se puede usar dentro de otra app, así que se paga por uso con saldo prepago: Claude Haiku 5.5 para las consultas y Claude Sonnet 5.6 solo para rutinas, para mantener el coste cerca de cero. Requiere un servidor mínimo (Cloudflare Worker, plan gratuito) que guarda la clave; se entra con un código de acceso, al principio solo para quien paga. Cambia la decisión del 2026-09-02 de posponer el backend solo para este uso: los entrenamientos siguen únicamente en el teléfono. | Publicada en 1.14.0 |
| 2026-12-23 | El asistente puede preparar entrenamientos, rutinas, cambios en el entrenamiento en curso y datos del perfil, pero solo propone: cada cambio lo hace la persona con un toque. No edita ni borra entrenamientos terminados, porque esos datos solo existen en el teléfono y un error no se podría deshacer. Las rutinas guardadas funcionan sin el asistente (IA-02, UX-01). | Implementada en 1.15.0 |
| 2026-12-25 | Agrupar en una sola versión las mejoras pendientes de rutinas, historial, comparación, peso del cuerpo, copias y accesibilidad, sin consultar cada cambio menor. | Implementada en 1.19.0 |
| 2026-12-25 | Poder elegir entre libras y kilogramos en toda la app. Los datos se siguen guardando en libras: la elección solo cambia lo que se ve y se escribe. | Implementada en 1.19.0 |
| 2026-12-23 | Reducir el espacio vacío de la app con datos útiles, usar iconos macizos con el detalle recortado y llevar el asistente a la barra de pestañas (UI-05). | Implementada en 1.16.0 |
