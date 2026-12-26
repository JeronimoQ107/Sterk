// IA-02: lo que el asistente puede preparar en Sterk. El modelo solo propone: la app revisa la propuesta, la muestra en una
// tarjeta y no cambia nada hasta que la persona toca el botón. Por eso el servidor no ejecuta nada y nunca hay una segunda llamada.
const text = (description) => ({ type: "string", description });
const integer = (description) => ({ type: "integer", description });
const amount = (description) => ({ type: "number", description });
const choice = (values, description) => ({ type: "string", enum: values, description });
const object = (properties, required) => ({ type: "object", properties, required, additionalProperties: false });
const array = (items, description) => ({ type: "array", items, description });

export const NEW_GROUPS = ["chest", "back", "shoulders", "rearDelts", "triceps", "biceps", "forearms", "quadriceps", "hamstrings", "glutes", "calves"];
const newGroup = choice(NEW_GROUPS, "Solo si la persona pidió por su nombre un ejercicio que no está en el catálogo: su grupo muscular, para crearlo. En cualquier otro caso, omítelo.");
const REASON = "Explicación para la persona, en una o dos frases: por qué esta propuesta, con sus datos. Se muestra encima de la tarjeta.";

// El nombre del campo lleva la unidad: así la app nunca confunde 60 kg con 60 lb. Los textos en libras son los de siempre.
const UNITS = {
  lb: { name: "libras", multiple: "múltiplo de 2,5", raise: "5 en ejercicios grandes, 2,5 en los de aislamiento" },
  kg: { name: "kilogramos", multiple: "múltiplo de 2,5 (de 1 con mancuernas ligeras)", raise: "2,5 en ejercicios grandes, 1,25 en los de aislamiento" },
};

const toolsFor = (unit) => [
  {
    name: "proponer_plan",
    description: "Muestra una tarjeta con una rutina de varios días o con un entrenamiento suelto (un solo día) para que la persona la guarde o la empiece. Úsala siempre que pida crear, armar o cambiar una rutina o un entrenamiento, que le digas qué hacer hoy con series y pesos, o que conviertas en rutina un texto que ha pegado. No la uses para responder dudas.",
    input_schema: object({
      motivo: text(REASON),
      nombre: text("Nombre corto de la rutina o del entrenamiento, sin fechas. Por ejemplo: «Torso y pierna»."),
      reemplaza: text("Nombre exacto de la rutina guardada que se está cambiando. Omítelo si es una rutina nueva o un entrenamiento suelto."),
      dias: array(object({
        nombre: text("Nombre del día, sin número. Por ejemplo: «Empuje»."),
        ejercicios: array(object({
          ejercicio: text("Nombre exacto del catálogo."),
          series: integer("Entre 1 y 10."),
          reps_min: integer("Mínimo de repeticiones por serie."),
          reps_max: integer("Máximo de repeticiones por serie. Igual que reps_min si es un número fijo."),
          [`peso_${unit}`]: amount(`Peso inicial en ${UNITS[unit].name}, ${UNITS[unit].multiple}, según sus últimas sesiones. Omítelo si nunca ha hecho el ejercicio o si va sin carga.`),
          [`subir_${unit}`]: amount(`Cuánto subir cuando complete todas las series con reps_max: ${UNITS[unit].raise}. Sterk aplica la subida. Omítelo sin carga.`),
          grupo_nuevo: newGroup,
        }, ["ejercicio", "series", "reps_min", "reps_max"]), "En el orden en que se hacen."),
      }, ["nombre", "ejercicios"]), "Un elemento por día de entrenamiento, hasta 7. Uno solo para un entrenamiento suelto."),
    }, ["motivo", "nombre", "dias"]),
  },
  {
    name: "ajustar_entrenamiento",
    description: "Muestra una tarjeta con cambios en el entrenamiento en curso para que la persona los aplique. Úsala solo si <ahora> incluye un entrenamiento en curso y pide cambiarlo: la máquina está ocupada, le queda poco tiempo, está cansada, quiere otro peso o añadir algo. Lo que ya tiene series marcadas no se puede quitar ni sustituir.",
    input_schema: object({
      motivo: text(REASON),
      cambios: array(object({
        accion: choice(["anadir", "quitar", "sustituir", "ajustar"], "«ajustar» cambia series, repeticiones o peso de las series sin marcar."),
        ejercicio: text("Nombre exacto. En «anadir», el nuevo; en los demás, uno del entrenamiento en curso."),
        por: text("Solo en «sustituir»: nombre exacto del ejercicio que ocupa su lugar."),
        series: integer("Total de series del ejercicio, contando las ya marcadas."),
        reps_min: integer("Mínimo de repeticiones por serie."),
        reps_max: integer("Máximo de repeticiones por serie."),
        [`peso_${unit}`]: amount(`Peso en ${UNITS[unit].name}, ${UNITS[unit].multiple}.`),
        grupo_nuevo: newGroup,
      }, ["accion", "ejercicio"]), "Solo lo que cambia."),
    }, ["motivo", "cambios"]),
  },
  {
    name: "guardar_perfil",
    description: "Muestra una tarjeta para guardar en el perfil un dato estable que la persona acaba de contar: objetivo, días por semana, minutos por sesión, equipo disponible o molestias que duran. Úsala cuando lo cuente y no esté ya en su perfil. No la uses para algo solo de hoy.",
    input_schema: object({
      motivo: text("Una frase corta: qué vas a recordar."),
      objetivo: choice(["strength", "muscle", "fat", "health"], "Ganar fuerza, ganar músculo, perder grasa o mantenerse en forma."),
      dias: integer("Días por semana, de 1 a 7."),
      minutos: integer("Minutos disponibles por entrenamiento."),
      equipo: choice(["gym", "dumbbells", "home"], "Gimnasio completo, mancuernas y banco, o en casa sin equipo."),
      notas: text("Texto completo de molestias o límites, incluido lo que ya había y siga siendo cierto. Máximo 200 caracteres."),
    }, ["motivo"]),
  },
].map((tool) => ({ ...tool, eager_input_streaming: true })); // llega a medida que se escribe: la app dibuja los días según aparecen

export const TOOLS = toolsFor("lb");
export const TOOLS_KG = toolsFor("kg");
