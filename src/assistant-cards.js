// IA-02: tarjetas con lo que propone el asistente. Aquí solo se lee la propuesta y se dibuja; guardar o aplicar lo hace assistant.js
// cuando la persona toca el botón.
import { escapeHtml } from "./format.js";
import { icon } from "./icons.js";
import { applyChanges, readChanges, readPlan, targetText, usablePlan } from "./routines.js";
import { EQUIPMENT, GOALS } from "./training-summary.js";

export const PROFILE_NOTES = 200;
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const reasonOf = (input) => (typeof input?.motivo === "string" ? input.motivo.trim().slice(0, 600) : "");
const same = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export const profileLabels = (profile = {}) => [
  ["goal", "Objetivo", GOALS[profile.goal]],
  ["days", "Días por semana", profile.days],
  ["minutes", "Tiempo por entrenamiento", profile.minutes && `${profile.minutes} min`],
  ["equipment", "Equipo", EQUIPMENT[profile.equipment]],
  ["notes", "Molestias o límites", profile.notes],
].filter(([, , value]) => value);

// Solo entran los campos conocidos y con valores razonables; los demás se conservan como estaban.
function readProfile(input) {
  const whole = (value, min, max) => { const number = Math.round(Number(value)); return number >= min && number <= max ? number : undefined; };
  const profile = {
    goal: Object.hasOwn(GOALS, String(input.objetivo)) ? input.objetivo : undefined,
    days: whole(input.dias, 1, 7),
    minutes: whole(input.minutos, 10, 240),
    equipment: Object.hasOwn(EQUIPMENT, String(input.equipo)) ? input.equipo : undefined,
    notes: typeof input.notas === "string" && input.notas.trim() ? input.notas.replace(/\s+/g, " ").trim().slice(0, PROFILE_NOTES) : undefined,
  };
  return Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined));
}

// Convierte la propuesta del modelo en algo que la app entiende, o null si no se puede usar.
// `action.unit` es la unidad que tenía la app al preguntar; las propuestas anteriores a 1.19.0 no la llevan y son en libras.
export function readProposal(action, catalog) {
  if (!isRecord(action) || !isRecord(action.input)) return null;
  const reason = reasonOf(action.input);
  if (action.name === "proponer_plan") { const plan = readPlan(action.input, catalog, action.unit); return plan && { type: "plan", reason, plan }; }
  if (action.name === "ajustar_entrenamiento") { const changes = readChanges(action.input); return changes.length ? { type: "changes", reason, changes } : null; }
  if (action.name === "guardar_perfil") { const profile = readProfile(action.input); return Object.keys(profile).length ? { type: "profile", reason, profile } : null; }
  return null;
}

const row = (title, detail, { muted = false, badge = "" } = {}) => `<div class="ui-row${muted ? " chat-off" : ""}"><span class="ui-row-main"><strong>${escapeHtml(title)}</strong>${detail ? `<span class="ui-muted">${escapeHtml(detail)}</span>` : ""}</span>${badge ? `<span class="chat-badge">${badge}</span>` : ""}</div>`;
const paragraph = (text) => (text ? `<p>${escapeHtml(text)}</p>` : "");
const done = (text) => `<p class="chat-done">${icon("done")}<span>${text}</span></p>`;
const footer = (text) => `<p class="ui-group-footer">${text}</p>`;

// `draft`: mientras llega no se sabe si habrá más días, así que el título es el del día.
function planRows(plan, draft = false) {
  const line = (item) => (item.status === "unknown" ? row(item.exercise, "No está en tu catálogo", { muted: true }) : row(item.exercise, targetText(item), { badge: item.status === "new" ? "Nuevo" : "" }));
  return plan.days.map((day, index) => `<h3 class="ui-group-header">${escapeHtml(plan.days.length > 1 ? `Día ${index + 1} · ${day.name}` : draft ? day.name : plan.name)}</h3><div class="ui-group">${day.exercises.map(line).join("")}</div>`).join("");
}

function planNotes(plan) {
  const exercises = plan.days.flatMap((day) => day.exercises);
  return [
    exercises.some((item) => item.status === "unknown") && "Lo que no está en tu catálogo no se añade.",
    exercises.some((item) => item.status === "new") && "Los ejercicios nuevos se crean en tu catálogo.",
    plan.days.length > 1 && exercises.some((item) => item.step) && "Cuando completes todas las series con el máximo de repeticiones, Sterk subirá el peso la vez siguiente.",
  ].filter(Boolean).join(" ");
}

function planCard({ plan }, turn, { routines, session, canUndo }) {
  const { result, routineId, sessionId } = turn.action;
  const button = (action, label, plain) => `<button class="${plain ? "ui-button-plain" : "ui-button"}" data-action="${action}" data-turn="${escapeHtml(turn.id)}">${escapeHtml(label)}</button>`;
  const notes = planNotes(plan), body = `${planRows(plan)}${notes ? footer(notes) : ""}`;
  // Deshecha la actualización, la propuesta se puede volver a usar.
  if (result === "saved" || result === "updated") {
    const routine = routines.find((item) => item.id === routineId);
    return `${body}${done(routine ? (result === "saved" ? "Guardada en tus rutinas" : `«${escapeHtml(routine.name)}» actualizada`) : "La guardaste y después la eliminaste")}${routine ? `<button class="ui-button" data-routine="${escapeHtml(routine.id)}">Ver rutina</button>${canUndo ? button("assistant-undo", "Deshacer", true) : ""}` : button("assistant-save", "Guardar de nuevo", true)}`;
  }
  if (result === "started") return `${body}${done("Entrenamiento empezado")}${session?.id === sessionId ? `<button class="ui-button" data-action="resume">Ir al entrenamiento</button>` : button("assistant-save", "Guardar como rutina", true)}`;
  if (!usablePlan(plan)) return `${body}${footer("No queda ningún ejercicio que se pueda añadir. Pide otra propuesta.")}`;
  if (plan.days.length === 1) return `${body}${button("assistant-start", "Empezar entrenamiento")}${button("assistant-save", "Guardar como rutina", true)}`;
  const replaced = plan.replaces && routines.find((item) => same(item.name, plan.replaces));
  return replaced
    ? `${body}${button("assistant-update", `Actualizar «${replaced.name}»`)}${button("assistant-save", "Guardar como nueva", true)}`
    : `${body}${button("assistant-save", "Guardar rutina")}`;
}

function changesCard({ changes }, turn, { catalog, session, lastEntry, canUndo }) {
  const { result, items: applied } = turn.action;
  const list = (items) => `<h3 class="ui-group-header">Cambios en tu entrenamiento</h3><div class="ui-group">${items.map((item) => row(item.title, item.problem || item.detail, { muted: Boolean(item.problem), badge: item.created ? "Nuevo" : "" })).join("")}</div>`;
  const resume = `<button class="ui-button" data-action="resume">Ir al entrenamiento</button>`;
  if (result && Array.isArray(applied)) return `${list(applied)}${done(result === "undone" ? "Cambios deshechos" : "Cambios aplicados")}${session ? resume : ""}${canUndo ? `<button class="ui-button-plain" data-action="assistant-undo" data-turn="${escapeHtml(turn.id)}">Deshacer</button>` : ""}`;
  if (!session) return `${list(changes.map((change) => ({ title: change.ejercicio })))}${footer("Ese entrenamiento ya no está en curso.")}`;
  const { items, changed } = applyChanges(session, changes, { catalog, lastEntry, create: () => "nuevo", unit: turn.action.unit });
  return `${list(items)}${changed ? `<button class="ui-button" data-action="assistant-apply" data-turn="${escapeHtml(turn.id)}">Aplicar cambios</button>` : footer("No queda ningún cambio que se pueda aplicar.")}`;
}

function profileCard({ profile }, turn) {
  return `<h3 class="ui-group-header">Tu perfil</h3><div class="ui-group">${profileLabels(profile).map(([, label, value]) => row(String(value), label)).join("")}</div>${turn.action.result === "profile" ? done("Guardado en tu perfil") : `<button class="ui-button" data-action="assistant-remember" data-turn="${escapeHtml(turn.id)}">Guardar en mi perfil</button>`}`;
}

export function proposalHtml(turn, context) {
  const proposal = readProposal(turn.action, context.catalog);
  if (!proposal) return "";
  const card = { plan: planCard, changes: changesCard, profile: profileCard }[proposal.type];
  return `${paragraph(proposal.reason)}${card(proposal, turn, context)}`;
}

// Mientras llega: el motivo y los días que ya se pueden leer, sin botones.
export function draftHtml(name, input, catalog, unit) {
  const plan = name === "proponer_plan" ? readPlan(input, catalog, unit) : null;
  const label = { proponer_plan: "Preparando", ajustar_entrenamiento: "Preparando los cambios", guardar_perfil: "Un momento" }[name] || "Pensando";
  return `${paragraph(reasonOf(input))}${plan ? planRows(plan, true) : ""}<p class="chat-waiting">${label}<i></i><i></i><i></i></p>`;
}
