// UX-01 e IA-02: reglas de las rutinas guardadas y de lo que propone el asistente. Sin interfaz ni almacenamiento.
// Lo que llega del modelo se revisa aquí entero: nombres contra el catálogo, números dentro de límites y nada más.
import { DEFAULT_EXERCISES, MUSCLE_GROUPS, isBodyweight, searchText } from "./data.js";
import { weightText } from "./format.js";
import { countsPart, parts, resetSet } from "./sets.js";
import { raiseWeight, startingWeight, toPounds } from "./units.js";

export const PLAN_LIMITS = Object.freeze({ days: 7, exercises: 15, sets: 10, reps: 100, weight: 2000, step: 50, name: 60, note: 600 });

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value.filter(isRecord) : []);
const text = (value, length) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, length) : "");
const number = (value) => (typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN);
const whole = (value, max) => (number(value) >= 1 ? Math.min(max, Math.round(number(value))) : null);
// Los pesos se guardan en libras. Cero o ausente significa «sin peso definido».
const pounds = (value, max) => (number(value) > 0 ? Math.min(max, number(value)) : null);
// Lo que propone el modelo se redondea a un peso que existe. El campo dice la unidad: `peso_lb` o `peso_kg`, según la que tenía la app
// al preguntar. Si llega el que no toca, se ignora: 60 no puede acabar siendo 60 lb cuando eran 60 kg (LOAD-02).
const GRID = { lb: 2.5, kg: 0.25 };
const proposed = (item, field, unit, max) => {
  const value = number(item[`${field}_${unit}`]);
  return value > 0 ? pounds(toPounds(Math.round(value / GRID[unit]) * GRID[unit], unit), max) : null;
};

/* ---------- Lectura de lo que propone el modelo ---------- */

const nameKey = (value) => searchText(value).replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9ñ]+/g, " ").trim();
export function matchExercise(name, catalog) {
  const key = nameKey(name);
  return key ? catalog.find((exercise) => nameKey(exercise.name) === key) || null : null;
}
// La categoría (Push, Pull o Legs) de un ejercicio nuevo es la de los ejercicios de su mismo grupo.
const categoryOf = (group) => DEFAULT_EXERCISES.find((exercise) => exercise.muscleGroup === group)?.category;

function readTarget(item, unit = "lb") {
  const reps = [whole(item.reps_min, PLAN_LIMITS.reps), whole(item.reps_max, PLAN_LIMITS.reps)].filter(Boolean);
  const [repsMin, repsMax] = reps.length ? [Math.min(...reps), Math.max(...reps)] : [null, null];
  return { sets: whole(item.series, PLAN_LIMITS.sets), repsMin, repsMax, weight: proposed(item, "peso", unit, PLAN_LIMITS.weight), step: proposed(item, "subir", unit, PLAN_LIMITS.step) };
}

// `status`: "known" (está en el catálogo), "new" (se creará, porque la persona lo pidió por su nombre) o "unknown" (no se añade).
export function readExercise(item, catalog, name = item.ejercicio) {
  const label = text(name, 50);
  if (!label) return null;
  const known = matchExercise(label, catalog);
  if (known) return { status: "known", exerciseId: known.id, exercise: known.name, muscleGroup: known.muscleGroup, category: known.category };
  const muscleGroup = Object.hasOwn(MUSCLE_GROUPS, String(item.grupo_nuevo)) ? item.grupo_nuevo : null;
  return muscleGroup
    ? { status: "new", exerciseId: null, exercise: label, muscleGroup, category: categoryOf(muscleGroup) }
    : { status: "unknown", exerciseId: null, exercise: label };
}

// Convierte la propuesta en días con ejercicios. Sirve también con la propuesta a medio llegar; devuelve null si no hay nada que mostrar.
export function readPlan(input, catalog, unit = "lb") {
  if (!isRecord(input)) return null;
  const days = list(input.dias).slice(0, PLAN_LIMITS.days).map((day, index) => {
    const seen = new Set();
    const exercises = list(day.ejercicios).slice(0, PLAN_LIMITS.exercises).flatMap((item) => {
      const exercise = readExercise(item, catalog);
      if (!exercise || seen.has(nameKey(exercise.exercise))) return [];
      seen.add(nameKey(exercise.exercise));
      const target = readTarget(item, unit);
      return [{ ...exercise, ...target, sets: target.sets || 3, repsMin: target.repsMin || 8, repsMax: target.repsMax || 12 }];
    });
    return { name: text(day.nombre, PLAN_LIMITS.name).replace(/^d[ií]a\s*\d+\s*[·:.–-]\s*/i, "") || `Día ${index + 1}`, exercises };
  }).filter((day) => day.exercises.length);
  if (!days.length) return null;
  return { name: text(input.nombre, PLAN_LIMITS.name) || (days.length > 1 ? "Rutina" : days[0].name), replaces: text(input.reemplaza, PLAN_LIMITS.name), days };
}
export const usablePlan = (plan) => plan.days.some((day) => day.exercises.some((exercise) => exercise.status !== "unknown"));

// Deja solo lo que se puede usar y crea los ejercicios nuevos. `create` recibe el ejercicio y devuelve su identificador.
export function resolveDays(days, create) {
  const created = new Map();
  return days.map((day) => ({
    name: day.name,
    exercises: day.exercises.filter((exercise) => exercise.status !== "unknown").map(({ status, ...exercise }) => {
      if (status !== "new") return exercise;
      const key = nameKey(exercise.exercise);
      if (!created.has(key)) created.set(key, create({ name: exercise.exercise, muscleGroup: exercise.muscleGroup, category: exercise.category }));
      return { ...exercise, exerciseId: created.get(key) };
    }),
  })).filter((day) => day.exercises.length);
}

/* ---------- Textos ---------- */

export const repsText = ({ repsMin, repsMax }) => (repsMin === repsMax ? `${repsMax}` : `${repsMin}–${repsMax}`);
export const targetText = (item) => [`${item.sets} × ${repsText(item)}`, item.weight ? weightText(item.weight) : ""].filter(Boolean).join(" · ");

/* ---------- Rutinas guardadas ---------- */

// Falla con cualquier formato que la app no sabría mostrar: storage.js lo trata como dato ilegible y no lo sobrescribe (DATA-02).
export function normalizeRoutine(routine) {
  const valid = isRecord(routine) && typeof routine.id === "string" && routine.id && Array.isArray(routine.days) && routine.days.length
    && routine.days.every((day) => isRecord(day) && Array.isArray(day.exercises) && day.exercises.every((item) => isRecord(item) && typeof item.exerciseId === "string" && typeof item.exercise === "string"));
  if (!valid) throw new TypeError("Formato inesperado.");
  return {
    ...routine,
    name: text(routine.name, PLAN_LIMITS.name) || "Rutina",
    days: routine.days.map((day, index) => ({
      ...day,
      name: text(day.name, PLAN_LIMITS.name) || `Día ${index + 1}`,
      exercises: day.exercises.map((item) => {
        const repsMax = whole(item.repsMax, PLAN_LIMITS.reps) || 12;
        return { ...item, sets: whole(item.sets, PLAN_LIMITS.sets) || 3, repsMin: Math.min(whole(item.repsMin, PLAN_LIMITS.reps) || repsMax, repsMax), repsMax, weight: pounds(item.weight, PLAN_LIMITS.weight), step: pounds(item.step, PLAN_LIMITS.step) };
      }),
    })),
  };
}

export const timeOf = (value) => new Date(value).getTime() || 0;
const sessionsOf = (routine, sessions) => sessions.filter((session) => session.plan?.id === routine.id).sort((a, b) => timeOf(b.startedAt) - timeOf(a.startedAt));

// Posición actual del día de un entrenamiento. Desde 1.19.0 el plan guarda también el `dayId`, porque los días se pueden quitar;
// null si ese día ya no existe. Sin `dayId` (1.15.0 a 1.17.0) vale la posición guardada.
function dayIndex(routine, plan) {
  if (!plan.dayId) return Number(plan.day);
  const index = routine.days.findIndex((day) => day.id === plan.dayId);
  return index >= 0 ? index : null;
}
// El día que toca es el siguiente al último que se terminó; se deduce del historial, así que borrar un entrenamiento lo corrige.
// Si se quitó el último día hecho, toca el que ocupa su lugar. Un día sin ejercicios se salta.
export function nextDay(routine, sessions) {
  const last = sessionsOf(routine, sessions)[0], count = routine.days.length;
  const done = last ? dayIndex(routine, last.plan) : -1;
  const next = (done === null ? Number(last.plan.day) : done + 1) % count || 0;
  const days = Array.from({ length: count }, (_, offset) => (next + offset) % count);
  return days.find((index) => routine.days[index].exercises.length) ?? next;
}
export const lastDone = (routine, day, sessions) => sessionsOf(routine, sessions).find((session) => dayIndex(routine, session.plan) === day)?.startedAt || null;
// La rutina que se sigue: la usada o guardada más recientemente. Una recién creada y todavía vacía no sustituye a la que se está haciendo.
export function currentRoutine(routines, sessions) {
  const recent = (routine) => Math.max(timeOf(routine.updatedAt), timeOf(sessionsOf(routine, sessions)[0]?.startedAt));
  const usable = (routine) => routine.days.some((day) => day.exercises.length);
  return [...routines].sort((a, b) => usable(b) - usable(a) || recent(b) - recent(a))[0] || null;
}

/* ---------- Rutinas hechas a mano ---------- */

// Ejercicio del catálogo como elemento de una rutina, con un objetivo de partida que después se cambia tocándolo.
export const routineItem = (exercise) => ({ exerciseId: exercise.id, exercise: exercise.name, muscleGroup: exercise.muscleGroup, category: exercise.category, ...(isBodyweight(exercise) ? { bodyweight: true } : {}), sets: 3, repsMin: 8, repsMax: 12, weight: null, step: null });

// Un entrenamiento guardado como día de una rutina: mismas series y, como objetivo, las repeticiones que se hicieron.
// Sin peso propio ni `since`, el primer día se empieza con los últimos registros.
export function itemsFromEntries(entries) {
  const seen = new Set();
  return entries.filter((entry) => !seen.has(entry.exerciseId) && seen.add(entry.exerciseId)).slice(0, PLAN_LIMITS.exercises).map((entry) => {
    const reps = entry.sets.flatMap((set) => parts(set).filter(countsPart).map((part) => part.reps));
    return {
      ...routineItem({ ...entry, id: entry.exerciseId, name: entry.exercise }),
      sets: Math.min(PLAN_LIMITS.sets, Math.max(1, entry.sets.length)),
      ...(reps.length ? { repsMin: Math.min(PLAN_LIMITS.reps, ...reps), repsMax: Math.min(PLAN_LIMITS.reps, Math.max(...reps)) } : {}),
    };
  });
}

/* ---------- De la rutina al entrenamiento ---------- */

// Se sube el peso cuando la última vez se completaron todas las series previstas con el máximo de repeticiones.
function shouldRaise(sets, item) {
  const full = sets.filter((set) => parts(set).every((part) => countsPart(part) && part.weight > 0 && part.reps >= item.repsMax));
  return Boolean(item.step) && full.length >= item.sets;
}

// Borrador de un ejercicio para la sesión. `last` es su última entrada del historial. Los pesos de la rutina valen para empezar:
// en cuanto hay un registro posterior a `since` (milisegundos), mandan los que se usaron de verdad.
export function exerciseDraft(item, last = null, since = 0) {
  const lastSets = last?.sets?.length ? last.sets : null;
  const newer = Boolean(lastSets) && timeOf(last.recordedAt) > since;
  const raise = newer && shouldRaise(lastSets, item);
  const weight = item.weight ?? null;
  const sets = Array.from({ length: item.sets }, (_, index) => {
    const base = resetSet(lastSets ? lastSets[index] || lastSets.at(-1) : { weight: isBodyweight(item) ? 0 : startingWeight(), reps: item.repsMin, completed: false });
    parts(base).forEach((part) => {
      if (raise) part.weight = raiseWeight(part.weight, item.step);
      else if (!newer && weight !== null) part.weight = weight;
      part.reps = raise || !newer ? item.repsMin : Math.min(item.repsMax, Math.max(item.repsMin, part.reps));
    });
    return base;
  });
  const target = { sets: item.sets, repsMin: item.repsMin, repsMax: item.repsMax, ...(raise ? { raise: item.step } : {}) };
  return { exerciseId: item.exerciseId, exercise: item.exercise, muscleGroup: item.muscleGroup, category: item.category, ...(item.bodyweight ? { bodyweight: true } : {}), unilateral: Boolean(sets[0]?.sides), sets, status: "pending", entryId: null, target };
}

/* ---------- Cambios en el entrenamiento en curso ---------- */

const ACTIONS = ["anadir", "quitar", "sustituir", "ajustar"];
export function readChanges(input) {
  return list(input?.cambios).slice(0, PLAN_LIMITS.exercises).filter((change) => ACTIONS.includes(change.accion) && text(change.ejercicio, 50) && (change.accion !== "sustituir" || text(change.por, 50)));
}

const hasMarks = (exercise) => exercise.sets.some((set) => parts(set).some((part) => part.completed));

// Aplica los cambios a una copia de la sesión y explica cada uno. Lo ya marcado o registrado nunca cambia.
// `lastEntry(id, nombre)` devuelve el último registro del ejercicio; `create`, el identificador de uno nuevo.
export function applyChanges(session, changes, { catalog, lastEntry = () => null, create = () => null, unit = "lb" }) {
  const result = structuredClone(session);
  const exercises = result.exercises;
  const current = exercises[result.exerciseIndex || 0];
  const find = (name) => exercises.findIndex((exercise) => nameKey(exercise.exercise) === nameKey(name));
  const build = (item, target) => {
    const exerciseId = item.status === "new" ? create({ name: item.exercise, muscleGroup: item.muscleGroup, category: item.category }) : item.exerciseId;
    // Sin peso propuesto se usa el de la última vez; con él, manda la propuesta.
    return exerciseDraft({ ...item, ...target, exerciseId }, lastEntry(exerciseId, item.exercise), target.weight ? Infinity : 0);
  };
  const items = changes.map((change) => {
    const name = text(change.ejercicio, 50), index = find(name), exercise = exercises[index], target = readTarget(change, unit);
    const label = exercise?.exercise || matchExercise(name, catalog)?.name || name;
    const fail = (title, problem) => ({ title, problem });

    if (change.accion === "anadir") {
      const title = `Añadir ${label}`, item = readExercise(change, catalog);
      if (exercise) return fail(title, "Ya está en el entrenamiento.");
      if (item.status === "unknown") return fail(title, "No está en tu catálogo.");
      const plan = { ...target, sets: target.sets || 3, repsMin: target.repsMin || 8, repsMax: target.repsMax || 12 };
      exercises.push(build(item, plan));
      return { title, detail: targetText(plan), created: item.status === "new" };
    }
    if (!exercise) return fail(`${change.accion === "quitar" ? "Quitar" : change.accion === "sustituir" ? "Cambiar" : "Ajustar"} ${label}`, "No está en el entrenamiento.");
    if (change.accion === "ajustar") {
      const title = `Ajustar ${label}`;
      if (exercise.status === "skipped") return fail(title, "Está omitido.");
      const marked = exercise.sets.filter((set) => parts(set).some((part) => part.completed)).length;
      const count = Math.max(1, marked, target.sets || exercise.sets.length), before = JSON.stringify(exercise.sets);
      while (exercise.sets.length > count) {
        const position = exercise.sets.findLastIndex((set) => !parts(set).some((part) => part.completed));
        exercise.sets.splice(position, 1);
      }
      while (exercise.sets.length < count) exercise.sets.push(resetSet(exercise.sets.at(-1)));
      exercise.sets.filter((set) => !parts(set).some((part) => part.completed)).forEach((set) => parts(set).forEach((part) => {
        if (target.weight) part.weight = target.weight;
        if (target.repsMin) part.reps = target.repsMin;
      }));
      if (JSON.stringify(exercise.sets) === before) return fail(title, marked === exercise.sets.length ? "Sus series ya están marcadas." : "Ya está así.");
      if (exercise.sets.length > marked) exercise.status = "pending";
      const reps = target.repsMin ? target : exercise.target?.repsMin ? exercise.target : null;
      if (reps) exercise.target = { sets: count, repsMin: reps.repsMin, repsMax: reps.repsMax };
      const pending = parts(exercise.sets.findLast((set) => !parts(set).some((part) => part.completed)) || exercise.sets.at(-1))[0];
      return { title, detail: targetText({ sets: count, repsMin: reps?.repsMin || pending.reps, repsMax: reps?.repsMax || pending.reps, weight: target.weight }) };
    }
    if (exercise.entryId || hasMarks(exercise)) return fail(`${change.accion === "quitar" ? "Quitar" : "Cambiar"} ${label}`, "Ya tiene series marcadas.");
    if (change.accion === "quitar") { exercises.splice(index, 1); return { title: `Quitar ${label}` }; }

    const item = readExercise(change, catalog, change.por), title = `Cambiar ${label} por ${item.exercise}`;
    if (item.status === "unknown") return fail(title, "No está en tu catálogo.");
    if (find(item.exercise) >= 0) return fail(title, "Ya está en el entrenamiento.");
    // Sin indicaciones, el nuevo ejercicio hereda las series y repeticiones del que sustituye, pero no su peso.
    const first = parts(exercise.sets[0] || { reps: 8 })[0], kept = exercise.target || { repsMin: first.reps || 8, repsMax: first.reps || 8 };
    const plan = { ...target, sets: target.sets || exercise.sets.length || 3, repsMin: target.repsMin || kept.repsMin, repsMax: target.repsMax || kept.repsMax };
    exercises[index] = build(item, plan);
    return { title, detail: targetText(plan), created: item.status === "new" };
  });
  const position = exercises.indexOf(current);
  result.exerciseIndex = position >= 0 ? position : Math.max(0, Math.min(result.exerciseIndex || 0, exercises.length - 1));
  return { session: result, items, changed: items.some((item) => !item.problem) };
}

/* ---------- Propuesta a medio llegar ---------- */

// Cierra un JSON incompleto para poder mostrar la propuesta mientras se escribe. Solo sirve para dibujar:
// lo que se guarda sale siempre del JSON completo.
export function partialJson(source) {
  const open = [];
  let quoted = false, escaped = false, comma = null;
  for (let at = 0; at < source.length; at += 1) {
    const letter = source[at];
    if (escaped) escaped = false;
    else if (letter === "\\") escaped = quoted;
    else if (letter === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (letter === "{" || letter === "[") open.push(letter === "{" ? "}" : "]");
    else if (letter === "}" || letter === "]") open.pop();
    else if (letter === ",") comma = { at, open: [...open] };
  }
  const close = (piece, pending) => { try { return JSON.parse(piece + [...pending].reverse().join("")); } catch { return undefined; } };
  const text = escaped ? source.slice(0, -1) : source; // una barra suelta al final anularía las comillas de cierre
  return close(text + (quoted ? '"' : ""), open) ?? (comma ? close(source.slice(0, comma.at), comma.open) : undefined) ?? null;
}
