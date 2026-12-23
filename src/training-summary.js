// IA-01: resumen de los entrenamientos que acompaña a cada pregunta al asistente.
// Sterk hace las cuentas con sus propias funciones y el modelo solo las explica: así no inventa récords ni sumas.
// El mismo día y con los mismos datos el texto es idéntico, para que el servidor pueda reutilizarlo sin volver a cobrarlo.
import { MUSCLE_GROUPS } from "./data.js";
import { formatTotal } from "./format.js";
import { availableSides, exerciseOptions, exerciseSeries, inPeriod, muscleGroupSets, overview, personalRecords } from "./progress.js";
import { SIDES, countsPart, countsSet } from "./sets.js";

export const GOALS = Object.freeze({ strength: "Ganar fuerza", muscle: "Ganar músculo", fat: "Perder grasa", health: "Mantenerme en forma" });

const DAY = 24 * 60 * 60 * 1000;
const WINDOW = 28;
const LIMITS = Object.freeze({ exercises: 40, points: 6, sessions: 15 });
// Estancado: varias sesiones y semanas seguidas sin superar la mejor marca, en un ejercicio que se sigue haciendo.
export const STALL = Object.freeze({ sessions: 4, days: 21, active: 45 });

const SIDE_NAMES = Object.freeze({ both: "", left: " · lado izquierdo", right: " · lado derecho" });
const midnight = (value) => { const date = new Date(value); return new Date(date.getFullYear(), date.getMonth(), date.getDate()); };
const daysBetween = (from, to) => Math.round((midnight(to) - midnight(from)) / DAY);
const day = (value) => new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
const plural = (count, one, many) => `${formatTotal(count)} ${count === 1 ? one : many}`;
const ago = (days) => (days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`);
// Los textos escritos a mano van en una sola línea y con un largo máximo.
const line = (value, length = 80) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, length);
const load = (weight, reps) => (weight > 0 ? `${formatTotal(weight)}×${reps}` : `${reps} reps sin carga`);

// Compara la mejor marca con lo que vino después. Sin carga (dominadas, por ejemplo) se comparan repeticiones.
export function exerciseTrend(points, now = new Date()) {
  if (!points.length) return null;
  const field = points.some((point) => point.estimatedOneRepMax > 0) ? "estimatedOneRepMax" : "maxReps";
  const best = Math.max(...points.map((point) => point[field]));
  const index = points.findIndex((point) => point[field] === best);
  const last = points.at(-1);
  const sessionsSince = points.length - 1 - index;
  const daysSince = daysBetween(points[index].date, last.date);
  const idle = daysBetween(last.date, now);
  const status = idle > STALL.active ? "idle"
    : points.length < STALL.sessions ? "few"
    : sessionsSince >= STALL.sessions && daysSince >= STALL.days ? "stalled"
    : sessionsSince <= 1 && index > 0 ? "rising" : "steady";
  return { status, field, best: points[index], last, sessionsSince, daysSince, idle };
}

const TREND_TEXT = {
  idle: (trend) => `sin hacerlo desde ${ago(trend.idle)}`,
  few: () => "pocos datos para ver tendencia",
  stalled: (trend) => `ESTANCADO: ${trend.sessionsSince} sesiones y ${trend.daysSince} días sin superar su mejor marca`,
  rising: () => "SUBIENDO: mejor marca reciente",
  steady: (trend) => (trend.sessionsSince ? `estable: ${plural(trend.sessionsSince, "sesión", "sesiones")} desde su mejor marca` : "estable"),
};

// Un ejercicio por lado da una fila por lado: izquierdo y derecho no se mezclan (igual que en Progreso).
export function exerciseTrends(sessions, now = new Date()) {
  const groups = new Map(sessions.flatMap((session) => session.entries.map((entry) => [entry.exerciseId, entry.muscleGroup])));
  return exerciseOptions(sessions).flatMap(({ id, name }) => availableSides(sessions, id).map((side) => {
    const points = exerciseSeries(sessions, id, side);
    return { id, name, side, muscleGroup: groups.get(id), points, trend: exerciseTrend(points, now) };
  })).sort((a, b) => new Date(b.trend.last.date) - new Date(a.trend.last.date));
}

// Series por grupo en los últimos 28 días y en los 28 anteriores, con los días que lleva cada grupo sin entrenarse.
export function muscleBalance(sessions, now = new Date()) {
  const recent = new Map(muscleGroupSets(inPeriod(sessions, WINDOW, now)).map(({ id, sets }) => [id, sets]));
  const before = new Date(midnight(now) - (WINDOW - 1) * DAY - 1);
  const previous = new Map(muscleGroupSets(inPeriod(sessions, WINDOW, before)).map(({ id, sets }) => [id, sets]));
  const last = new Map();
  for (const session of sessions) for (const entry of session.entries) {
    if (!entry.sets.some(countsSet)) continue;
    const date = new Date(session.startedAt);
    if (!last.has(entry.muscleGroup) || date > last.get(entry.muscleGroup)) last.set(entry.muscleGroup, date);
  }
  return Object.keys(MUSCLE_GROUPS).map((id) => ({ id, recent: recent.get(id) || 0, previous: previous.get(id) || 0, idle: last.has(id) ? daysBetween(last.get(id), now) : null }));
}

function setsText(sets) {
  const side = (part, name) => (countsPart(part) ? `${name} ${load(part.weight, part.reps)}` : "");
  return sets.filter(countsSet).map((set) => (set.sides ? SIDES.map((name) => side(set.sides[name], name === "left" ? "I" : "D")).filter(Boolean).join(" ") : load(set.weight, set.reps))).join(", ");
}

function profileText(profile = {}) {
  const lines = [
    GOALS[profile.goal] && `Objetivo: ${GOALS[profile.goal]}`,
    profile.days && `Días disponibles por semana: ${Number(profile.days)}`,
    line(profile.notes, 300) && `Molestias o límites: ${line(profile.notes, 300)}`,
  ].filter(Boolean);
  return lines.length ? lines.join("\n") : "Sin definir.";
}

function activityText(sessions, now) {
  if (!sessions.length) return "Todavía no hay entrenamientos guardados.";
  const dates = sessions.map((session) => new Date(session.startedAt)).sort((a, b) => a - b);
  const period = (end) => { const { sessions: count, sets } = overview(inPeriod(sessions, WINDOW, end)); return `${plural(count, "entrenamiento", "entrenamientos")} y ${plural(sets, "serie", "series")}`; };
  return [
    `Guardados: ${plural(sessions.length, "entrenamiento", "entrenamientos")} desde el ${day(dates[0])}.`,
    `Últimos ${WINDOW} días: ${period(now)}. ${WINDOW} días anteriores: ${period(new Date(midnight(now) - (WINDOW - 1) * DAY - 1))}.`,
    `Último entrenamiento: ${ago(daysBetween(dates.at(-1), now))} (${day(dates.at(-1))}).`,
  ].join("\n");
}

function exerciseText({ name, side, muscleGroup, points, trend }) {
  const records = personalRecords(points);
  const value = (point) => (trend.field === "maxReps" ? `${point.maxReps} reps sin carga` : `${load(point.weight, point.reps)} (estimado ${formatTotal(Math.round(point.estimatedOneRepMax))})`);
  const heaviest = trend.field === "maxReps" ? "" : ` Mayor carga: ${load(records.weight.maxWeight, records.weight.maxWeightReps)}.`;
  const latest = points.slice(-LIMITS.points).reverse().map((point) => `${day(point.date)} ${value(point)}, ${plural(point.setCount, "serie", "series")}`).join("; ");
  return `- ${line(name)}${SIDE_NAMES[side]} [${MUSCLE_GROUPS[muscleGroup] || "Otro"}] ${TREND_TEXT[trend.status](trend)}. Mejor marca: ${value(trend.best)} el ${day(trend.best.date)}.${heaviest} Últimas: ${latest}.`;
}

function sessionText(session) {
  const minutes = Math.round((session.durationSeconds || 0) / 60);
  const exercises = [...session.entries].sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt)).map((entry) => [line(entry.exercise), setsText(entry.sets)]).filter(([, sets]) => sets);
  return `- ${day(session.startedAt)} · ${line(session.label)}${minutes ? ` · ${minutes} min` : ""}: ${exercises.map(([name, sets]) => `${name} ${sets}`).join("; ") || "sin series"}`;
}

function activeText(active) {
  const exercises = active.exercises.map((exercise) => {
    const done = setsText(exercise.sets || []);
    return `${line(exercise.exercise)} ${exercise.status === "skipped" ? "omitido" : done || "pendiente"}`;
  });
  return exercises.length ? exercises.join("; ") : "sin ejercicios todavía";
}

function catalogText(catalog) {
  return Object.entries(MUSCLE_GROUPS).map(([id, label]) => [label, catalog.filter((exercise) => exercise.muscleGroup === id).map((exercise) => line(exercise.name))])
    .filter(([, names]) => names.length).map(([label, names]) => `${label}: ${names.join(", ")}`).join("\n");
}

// `sessions` son los entrenamientos del historial, del más reciente al más antiguo; `active`, la sesión en curso o null.
export function trainingSummary({ sessions, catalog, profile, active = null, now = new Date() }) {
  const trends = exerciseTrends(sessions, now).slice(0, LIMITS.exercises);
  const section = (title, text) => `## ${title}\n${text}`;
  return [
    `Fecha de hoy: ${new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now)}`,
    section("Perfil", profileText(profile)),
    section("Actividad", activityText(sessions, now)),
    ...(active ? [section("Entrenamiento en curso, sin guardar todavía", activeText(active))] : []),
    section(`Series por grupo muscular (últimos ${WINDOW} días / ${WINDOW} anteriores / último día)`, muscleBalance(sessions, now).map(({ id, recent, previous, idle }) => `${MUSCLE_GROUPS[id]}: ${recent} / ${previous} / ${idle === null ? "sin registros" : ago(idle)}`).join("\n")),
    ...(trends.length ? [section("Ejercicios, del más reciente al más antiguo", trends.map(exerciseText).join("\n"))] : []),
    ...(sessions.length ? [section(`Últimos entrenamientos (peso×repeticiones; I y D son los lados)`, sessions.slice(0, LIMITS.sessions).map(sessionText).join("\n"))] : []),
    section("Catálogo de ejercicios disponibles", catalogText(catalog)),
  ].join("\n\n");
}

// Preguntas de ejemplo: si algo está estancado, la primera lo menciona.
export function suggestedQuestions(sessions, now = new Date()) {
  const routine = "Crea una rutina para mi semana";
  if (!sessions.length) return [routine, "¿Cómo empiezo a entrenar fuerza?"];
  const stalled = exerciseTrends(sessions, now).find(({ trend }) => trend.status === "stalled");
  return [stalled ? `¿Cómo vuelvo a avanzar en ${line(stalled.name)}?` : "¿En qué ejercicios estoy avanzando?", "¿Qué entreno hoy?", "¿Cómo va mi último mes?", routine];
}
