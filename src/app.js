import { CATEGORY_LABELS, CATEGORY_ORDER, DEFAULT_ENTRY, EXERCISE_ANIMATIONS, EXERCISE_IMAGES, MUSCLE_GROUPS, categoryLabel, isBodyweight, matchesExercise, searchText } from "./data.js";
import { storage } from "./storage.js";
import { createSnapshots } from "./snapshots.js";
import { APP_VERSION } from "./version.js";

import { SIDES, parts, countsPart, entryTotals, resetSet } from "./sets.js";
import { backupStatus, deliverBackup } from "./backup.js";
import { openHistoryEditor } from "./history-edit.js";
import { openWeightPicker } from "./weight-picker.js";
import { bindWeightControl, neighborText } from "./weight-control.js";
import { bindRepsControl } from "./reps-control.js";
import { openRepsPicker } from "./reps-picker.js";
import { homeDashboard, progressDashboard, settingsDashboard, comparisonList, plural, metricsRow, segmented } from "./dashboard.js";
import { compareEntries, exerciseOptions, frequentExercises, sharedVolume } from "./progress.js";
import { icon, checkMark } from "./icons.js";
import { paint, transition, transitionKind, afterPause, sweep, slideIn, fadeIn, reorder, roll, bindFolds, playSummary } from "./motion.js";
import { showSheet, ask, notice } from "./sheet.js";
import { bindChart, chartState, morphChart } from "./progress-chart.js";
import { escapeHtml, formatDayMonth, formatNumber, formatTotal, formatVolume, loadText, stepText, volumeText, weightText } from "./format.js";
import { fromPounds, setWeightUnit, shownVolume, shownWeight, startingWeight, toPounds, unitName, weightUnit } from "./units.js";
import { createAssistant } from "./assistant.js";
import { createRoutines } from "./routine-view.js";
import { repsText } from "./routines.js";

const app = document.querySelector("#app");
const toast = document.querySelector("#toast");
const importInput = document.querySelector("#import-data");
const state = { view: "home", session: null, exerciseIndex: 0, historySessionId: null, historyFilter: "all", historyQuery: "", completion: null, updateWaiting: false, builderSelection: [], builderQuery: "", adding: false, builderFor: null, assistantFrom: "home", routineId: null, routineFrom: "home" };

const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
const capitalize = (text) => text.charAt(0).toLocaleUpperCase("es-CO") + text.slice(1);
const formatDate = (value) => new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
const formatTime = (value) => new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const inputDate = (value) => {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const todayInputDate = () => inputDate(new Date());
const dateTimeOnWorkoutDate = (time, workoutDate) => {
  const clock = new Date(time);
  const date = new Date(workoutDate);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), clock.getHours(), clock.getMinutes(), clock.getSeconds(), clock.getMilliseconds()).toISOString();
};
const elapsedSeconds = (startedAt, endedAt = Date.now()) => Math.max(0, Math.floor((new Date(endedAt) - new Date(startedAt)) / 1000));
const formatDuration = (seconds) => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  return [hours, minutes, remaining].map((value) => String(value).padStart(2, "0")).join(":");
};
const uniqueCategories = (items) => CATEGORY_ORDER.filter((category) => items.some((item) => item.category === category || item.categoryTags?.includes(category)));
const categoryKey = (categories) => CATEGORY_ORDER.filter((category) => categories.includes(category)).join("+");
function draft(index = state.exerciseIndex) { return state.session.exercises[index]; }
function entrySets(entry) { return entry.sets || (entry.reps || []).map((reps, index) => ({ weight: entry.weight || 0, reps, completed: entry.completedSets?.[index] ?? true })); }
function selectedExercises() { const catalog = storage.getExerciseCatalog(); return state.builderSelection.map((id) => catalog.find((exercise) => exercise.id === id)).filter(Boolean); }

function sideLabel(side, exercise = draft()) {
  const leg = exercise?.category === "legs";
  return side === "left" ? (leg ? "Pierna izquierda" : "Brazo izquierdo") : (leg ? "Pierna derecha" : "Brazo derecho");
}
function setDescription(set, bodyweight = false) {
  const load = (weight) => (!bodyweight ? `${weightText(weight)} × ` : weight > 0 ? `peso del cuerpo más ${weightText(weight)} × ` : "peso del cuerpo × ");
  const describe = (part) => `${load(part.weight)}${part.reps}${part.completed === false ? " (pendiente)" : ""}`;
  return set.sides ? SIDES.map((side) => `${side === "left" ? "Izq." : "Der."} ${describe(set.sides[side])}`).join(" · ") : describe(set);
}
function editablePart(index, side) { const set = draft().sets[index]; return side ? set.sides[side] : set; }
function markEdited() {
  const current = draft();
  current.status = "pending";
  current.sets.forEach((set) => { if (set.sides) set.completed = SIDES.every((side) => set.sides[side].completed); });
}
// UX-02: cada serie es una fila de la lista (por lado, dos filas: I y D) con un solo marcador por fila.
function weightButton(part, index, side) {
  const value = fromPounds(part.weight), shown = shownWeight(value);
  const near = (steps, name = "") => `<span class="weight-neighbor" data-weight-offset="${steps}"${name} aria-hidden="true">${neighborText(value, steps)}</span>`;
  return `<button class="weight-value" role="spinbutton" aria-valuemin="0" aria-valuenow="${shown}" aria-valuetext="${shown} ${unitName()}" aria-describedby="weight-help" data-edit-weight="${index}" data-side="${side}" aria-label="Peso${side ? ` ${sideLabel(side)}` : ""}, serie ${index + 1}">${near(-2)}${near(-1, " data-weight-previous")}<span data-weight-offset="0" data-weight-number>${formatNumber(shown)}</span>${near(1, " data-weight-next")}${near(2)}</button>`;
}
function repsButton(part, index, side) {
  return `<button class="reps-value" role="spinbutton" aria-valuemin="0" aria-valuemax="999" aria-valuenow="${part.reps}" aria-valuetext="${part.reps} repeticiones" aria-describedby="weight-help" data-edit-reps="${index}" data-side="${side}" aria-label="Repeticiones${side ? ` ${sideLabel(side)}` : ""}, serie ${index + 1}"><span data-reps-offset="-2" aria-hidden="true">${part.reps >= 2 ? part.reps - 2 : ""}</span><span data-reps-offset="-1" aria-hidden="true">${part.reps >= 1 ? part.reps - 1 : ""}</span><span data-reps-offset="0">${part.reps}</span><span data-reps-offset="1" aria-hidden="true">${part.reps < 999 ? part.reps + 1 : ""}</span><span data-reps-offset="2" aria-hidden="true">${part.reps < 998 ? part.reps + 2 : ""}</span></button>`;
}
// Resultado de la misma serie (y lado) la última vez; solo cuenta lo que se marcó como hecho, con repeticiones (MET-01).
function previousPart(previousSets, index, side) {
  const set = previousSets?.[index];
  const part = !set ? null : side ? (set.sides ? set.sides[side] : set) : (set.sides ? null : set);
  return countsPart(part) ? part : null;
}
function renderSetRows(set, index, previousSets, bodyweight = false) {
  const row = (part, side = "") => {
    const previous = previousPart(previousSets, index, side);
    const before = previous ? loadText(previous.weight, previous.reps, bodyweight) : "—";
    const label = `${side === "right" ? "" : index + 1}${side ? `<small>${side === "left" ? "I" : "D"}</small>` : ""}`;
    return `<div class="ex-row ${part.completed ? "done" : ""}" role="listitem" data-key="set-${index}-${side || "both"}" data-enter><span class="ex-sweep" aria-hidden="true"></span><span class="ex-n">${label}</span><span class="ex-prev${before.length > 9 ? " long" : ""}">${before}</span>${weightButton(part, index, side)}${repsButton(part, index, side)}<button class="ex-check" data-toggle-set="${index}" ${side ? `data-side="${side}"` : ""} aria-pressed="${part.completed}" aria-label="${part.completed ? "Desmarcar" : "Completar"} serie ${index + 1}${side ? `, ${sideLabel(side)}` : ""}">${checkMark()}</button></div>`;
  };
  return set.sides ? SIDES.map((side) => row(set.sides[side], side)).join("") : row(set);
}
function renderEmptySession() {
  renderShell(`<section class="screen ui-screen empty-session"><nav class="ui-nav"><button class="ui-back" data-action="leave-session">${icon("left")}<span>Inicio</span></button></nav><header class="ui-title"><h1>Tu sesión sigue abierta</h1><p>${timer(state.session.clockStartedAt || state.session.startedAt)} · Añade el próximo ejercicio cuando estés listo.</p></header><button class="ui-button" data-action="add-exercises">Añadir ejercicio</button><div class="ui-group ui-group-end"><button class="ui-row ui-row-link" data-action="manage-session"><span class="ui-row-icon">${icon("edit")}</span><span class="ui-row-main">Editar entrenamiento</span></button><button class="ui-row ui-row-link" data-action="finish-session"><span class="ui-row-icon">${icon("flag")}</span><span class="ui-row-main">Finalizar entrenamiento</span></button></div></section>`);
}
function openSessionEditor() {
  const dialog = document.createElement("dialog");
  dialog.className = "session-editor";
  dialog.setAttribute("aria-label", "Editar entrenamiento");
  const draw = () => {
    dialog.innerHTML = `<h2 tabindex="-1" autofocus>Tu entrenamiento</h2><div class="sheet-scroll" data-scroll><label class="session-date-field"><span>Fecha del entrenamiento</span><input type="date" data-session-date value="${inputDate(state.session.startedAt)}" max="${todayInputDate()}"><small>Úsala para registrar un entrenamiento anterior.</small></label><div class="ui-group">${state.session.exercises.map((exercise, index) => `<div class="selected-row" data-key="${escapeHtml(exercise.exerciseId)}"><span class="num">${index + 1}</span><strong>${escapeHtml(exercise.exercise)}</strong><button data-move="${index}" data-direction="-1" ${index === 0 ? "disabled" : ""} aria-label="Subir ${escapeHtml(exercise.exercise)}">${icon("up")}</button><button data-move="${index}" data-direction="1" ${index === state.session.exercises.length - 1 ? "disabled" : ""} aria-label="Bajar ${escapeHtml(exercise.exercise)}">${icon("down")}</button><button data-remove="${index}" aria-label="Quitar ${escapeHtml(exercise.exercise)}">${icon("close")}</button></div>`).join("") || `<p class="ui-row ui-muted">No hay ejercicios. Puedes añadir más.</p>`}</div></div><button class="ui-button" data-close>Listo</button>`;
  };
  dialog.addEventListener("change", (event) => {
    if (!event.target.matches?.("[data-session-date]")) return;
    try {
      changeActiveSessionDate(event.target.value);
      draw();
      showToast("Fecha actualizada");
    } catch (error) {
      notice(error.message, "No se cambió la fecha");
      draw();
    }
  });
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-close]")) return dialog.close();
    const move = event.target.closest("[data-move]");
    const remove = event.target.closest("[data-remove]");
    const current = draft();
    const apply = () => {
      state.exerciseIndex = Math.max(0, state.session.exercises.indexOf(current));
      persistSession(); render(); reorder(dialog, ".selected-row", draw);
    };
    if (move) {
      const from = Number(move.dataset.move), to = from + Number(move.dataset.direction);
      if (to < 0 || to >= state.session.exercises.length) return;
      [state.session.exercises[from], state.session.exercises[to]] = [state.session.exercises[to], state.session.exercises[from]];
      apply();
    } else if (remove) {
      const index = Number(remove.dataset.remove), exercise = state.session.exercises[index];
      ask({ title: `¿Quitar ${exercise.exercise}?`, text: "Se eliminarán sus series y su registro en esta sesión. El historial anterior se conserva.", action: "Quitar", danger: true }, () => {
        if (exercise.entryId) storage.deleteWorkoutEntry(exercise.entryId);
        state.session.exercises.splice(state.session.exercises.indexOf(exercise), 1);
        apply();
      });
    }
  });
  dialog.addEventListener("close", () => dialog.remove());
  draw(); document.body.append(dialog); showSheet(dialog);
}
function handleSessionClick(event) {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "add-exercises") {
    commitCurrentExercise();
    state.adding = true; state.builderSelection = []; state.builderQuery = ""; state.view = "builder"; persistSession(); render(); return true;
  }
  if (action === "manage-session") { openSessionEditor(); return true; }
  if (action === "exercise-menu") { openExerciseMenu(); return true; }
  if (action === "copy-sides") {
    draft().sets.forEach((set) => { if (set.sides) { set.sides.right.weight = set.sides.left.weight; set.sides.right.reps = set.sides.left.reps; } });
    markEdited(); persistSession(); render(); return true;
  }
  if (action === "finish-session") {
    commitCurrentExercise();
    if (state.session.exercises.some((exercise) => exercise.status === "pending")) {
      const pending = state.session.exercises.filter((exercise) => exercise.status === "pending").length;
      notice("Marca al menos una serie u omite los ejercicios pendientes antes de finalizar. También puedes quitarlos desde Editar entrenamiento.", pending === 1 ? "Queda 1 ejercicio pendiente" : `Quedan ${pending} ejercicios pendientes`);
      render(); return true;
    }
    if (!storage.getEntries().some((entry) => entry.sessionId === state.session.id)) {
      ask({ title: "¿Cerrar sin guardar?", text: "No hay ejercicios registrados, así que esta sesión no aparecerá en el historial.", action: "Cerrar sesión", danger: true, cancel: "Seguir entrenando" }, () => { storage.clearActiveSession(); goHome(); });
      return true;
    }
    ask({ title: "¿Finalizar el entrenamiento?", text: `${plural(entryTotals(storage.getEntries().filter((entry) => entry.sessionId === state.session.id)).setCount, "serie registrada", "series registradas")} en ${formatDuration(elapsedSeconds(state.session.clockStartedAt || state.session.startedAt))}.`, action: "Finalizar entrenamiento", cancel: "Seguir entrenando" }, completeSession);
    return true;
  }
  if (action === "toggle-unilateral") {
    const current = draft();
    const change = (sets) => { current.sets = sets; current.unilateral = !current.unilateral; markEdited(); persistSession(); render(); };
    if (!current.unilateral) change(current.sets.map((set) => ({ sides: { left: resetSet(set), right: resetSet(set) }, completed: false })));
    else ask({ title: "¿Dejar de registrar por lado?", text: "Se conservarán los valores izquierdos y se eliminarán los derechos de este ejercicio en la sesión actual.", action: "Registrar sin lados", danger: true }, () => change(current.sets.map((set) => ({ ...set.sides.left }))));
    return true;
  }
  const copy = event.target.closest("[data-copy-side]");
  if (copy) {
    const set = draft().sets[Number(copy.dataset.copySide)], from = copy.dataset.side, to = from === "left" ? "right" : "left";
    set.sides[to].weight = set.sides[from].weight; set.sides[to].reps = set.sides[from].reps;
    markEdited(); persistSession(); render(); return true;
  }
  return false;
}

app.addEventListener("toggle", (event) => {
  if (event.target.matches?.(".ex-technique")) { state.techniqueOpen = event.target.open; mountTechnique(); return; }
  if (!event.target.matches?.(".catalog-group") || state.builderQuery) return;
  state.builderOpen ||= {}; state.builderOpen[event.target.dataset.group] = event.target.open;
}, true);

app.addEventListener("input", (event) => {
  if (assistant.handleInput(event)) return;
  if (event.target.id === "history-search") {
    state.historyQuery = event.target.value;
    renderHistory();
    return;
  }
  if (event.target.id !== "exercise-search") return;
  state.builderQuery = event.target.value;
  const catalog = storage.getExerciseCatalog();
  const items = [...app.querySelectorAll("[data-catalog-id]")];
  items.forEach((item) => { item.hidden = !matchesExercise(catalog.find((exercise) => exercise.id === item.dataset.catalogId), state.builderQuery); });
  app.querySelectorAll(".catalog-group").forEach((group) => { group.hidden = ![...group.querySelectorAll("[data-catalog-id]")].some((item) => !item.hidden); group.open = Boolean(state.builderQuery || state.builderOpen?.[group.dataset.group]); group.querySelector("[data-count-label]").hidden = Boolean(state.builderQuery); });
  const found = items.some((item) => !item.hidden);
  app.querySelector("#search-empty").hidden = found;
  app.querySelector(".frequent-exercises")?.toggleAttribute("hidden", Boolean(state.builderQuery));
  app.querySelector("[data-custom-label]").textContent = customLabel(!found);
  app.querySelector(".custom-exercise input[name=name]").value = state.builderQuery;
});

// UX-03: un solo sitio para crear un ejercicio; si la búsqueda no encuentra nada, ofrece crearlo con ese nombre.
const customLabel = (missing) => (missing && state.builderQuery.trim() ? `Crear «${state.builderQuery.trim()}»` : "Crear ejercicio propio");

function newExerciseDraft(exercise) {
  const previous = storage.getLastExerciseEntry(exercise.id, exercise.name, state.session?.id);
  const sets = previous
    ? entrySets(previous).map(resetSet)
    : DEFAULT_ENTRY.reps.map((reps) => ({ weight: isBodyweight(exercise) ? 0 : startingWeight(), reps, completed: false }));
  return { exerciseId: exercise.id, exercise: exercise.name, muscleGroup: exercise.muscleGroup, category: exercise.category, ...(exercise.bodyweight ? { bodyweight: true } : {}), unilateral: Boolean(sets[0]?.sides), sets, status: "pending", entryId: null };
}

function persistSession() {
  if (!state.session) return;
  state.session.exerciseIndex = state.exerciseIndex;
  state.session.categoryTags = uniqueCategories(state.session.exercises);
  storage.saveActiveSession(state.session);
}

function startSession() {
  const selected = selectedExercises();
  if (selected.length) openSession(selected.map(newExerciseDraft));
}

// `plan` indica de qué rutina y día sale el entrenamiento ({ id, day }); se guarda también al terminarlo.
function openSession(exercises, plan = null) {
  const startedAt = new Date().toISOString();
  state.session = { id: uid(), startedAt, clockStartedAt: startedAt, categoryTags: uniqueCategories(exercises), trackingMode: "set", exerciseIndex: 0, exercises, ...(plan ? { plan } : {}) };
  state.exerciseIndex = 0;
  state.adding = false;
  state.view = "exercise";
  persistSession();
  render();
}

// Descarta la sesión en curso solo después de confirmarlo. `start` recibe si había una.
function replaceSession(start) {
  const active = storage.getActiveSession();
  if (!active) return start();
  ask({ title: "¿Reemplazar la sesión en curso?", text: "Se descartan sus series y registros.", action: "Empezar otro", danger: true }, () => { storage.deleteSession(active.id); storage.clearActiveSession(); start(); });
}

// Empieza un entrenamiento de una rutina o del asistente. Los borradores se crean tras confirmar, cuando la sesión anterior ya no cuenta.
function beginSession(createDrafts, plan = null, onStart = () => {}) {
  replaceSession(() => { openSession(createDrafts(), plan); onStart(state.session.id); });
}

// Sustituye la sesión en curso por la que devuelve el asistente al aplicar o deshacer cambios.
function updateSession(session) {
  storage.saveActiveSession({ ...session, categoryTags: uniqueCategories(session.exercises) });
  if (!state.session) return;
  state.session = storage.getActiveSession();
  state.exerciseIndex = state.session.exerciseIndex;
}

function resumeSession() {
  state.session = storage.getActiveSession();
  if (!state.session) return goHome();
  state.exerciseIndex = Math.max(0, Math.min(state.session.exerciseIndex || 0, state.session.exercises.length - 1));
  state.view = "exercise";
  render();
}

function goHome() { state.view = "home"; state.session = null; state.completion = null; render(); }
function timer(startedAt, className = "") { return `<span class="session-timer ${className}" role="timer" aria-live="off" data-session-start="${escapeHtml(startedAt)}">${formatDuration(elapsedSeconds(startedAt))}</span>`; }

function changeActiveSessionDate(localDate) {
  if (!localDate || localDate > todayInputDate()) throw new Error("Elige una fecha válida que no esté en el futuro.");
  storage.changeSessionDate(state.session.id, localDate);
  state.session = storage.getActiveSession();
}

// DATA-02: aviso permanente mientras alguna clave guardada no se pueda leer.
function storageWarning() {
  const problems = storage.getStorageProblems();
  if (!problems.length) return "";
  return `<section class="storage-warning" aria-labelledby="storage-warning-title"><h2 id="storage-warning-title">No se pudieron leer algunos datos</h2><p>Afecta a: ${escapeHtml(problems.map((problem) => problem.label).join(", "))}. Sterk los conserva sin modificarlos, por eso algunas acciones quedan bloqueadas. Exporta una copia y no borres la app.</p><button data-action="export">Exportar copia</button></section>`;
}

// Pantallas desde las que se abre el asistente sin ser pestañas, con el texto de su botón de volver.
const ASSISTANT_BACK = { exercise: "Entrenamiento", complete: "Resumen", routine: "Rutina" };
const TABS = [["home", "Inicio", "home"], ["history", "Historial", "history"], ["assistant", "Asistente", "chat"], ["progress", "Progreso", "chart"], ["settings", "Ajustes", "settings"]];
// UI-05: el asistente es una pestaña más si está activado. Abierto desde un entrenamiento, su resumen o una rutina, sigue siendo una pantalla con volver.
const assistantPushed = () => Object.hasOwn(ASSISTANT_BACK, state.assistantFrom);
const hasTabs = () => (state.view === "assistant" ? !assistantPushed() : !["exercise", "complete", "builder", "routine"].includes(state.view));
function renderShell(content, active = "") {
  content = content.replace(/^<section[^>]*>/, (opening) => `${opening}${storageWarning()}`);
  // UI-03: barra flotante solo con iconos; los nombres quedan para VoiceOver.
  const visibleTabs = TABS.filter(([view]) => view !== "assistant" || assistant.active());
  const tabs = !hasTabs() ? "" : `<nav class="bottom-nav" style="--tabs:${visibleTabs.length}" aria-label="Navegación principal">${visibleTabs.map(([view, label, name]) => `<button data-view="${view}" class="${active === view ? "active" : ""}" ${active === view ? 'aria-current="page"' : ""}>${icon(name, active === view)}<span class="visually-hidden">${label}</span></button>`).join("")}</nav>`;
  paint(app, `${content}${tabs}`, renderedView !== state.view);
  updateTimers();
}

// Avance por ejercicio: cada segmento se llena con las series hechas. En Inicio es decorativo; en el ejercicio, cada uno lleva al suyo.
const exerciseShare = (exercise) => exercise.status === "skipped" || !exercise.sets.length ? 0 : exercise.sets.filter((set) => parts(set).every(countsPart)).length / exercise.sets.length;

function renderHome() {
  const active = storage.getActiveSession();
  const activeLabel = active ? categoryLabel(uniqueCategories(active.exercises)) || "Entrenamiento" : "";
  const index = active ? Math.max(0, Math.min(active.exerciseIndex || 0, active.exercises.length - 1)) : 0;
  const current = active?.exercises?.[index];
  const today = capitalize(new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long" }).format(new Date()));
  const update = state.updateWaiting ? `<button class="ui-banner" data-action="update-app">Hay una versión nueva de Sterk. Toca para actualizar.</button>` : "";
  const sessions = getHistorySessions(), planned = active ? "" : routines.home();
  // DATA-04: sin un entrenamiento en curso, avisa cuando hay entrenamientos que ninguna copia tiene.
  const backup = active ? null : backupStatus(sessions, storage.getSettings());
  const backupNote = backup?.due ? `<div class="ui-group backup-note"><button class="ui-row" data-action="export"><span class="ui-row-icon">${icon("export")}</span><span class="ui-row-main"><strong>Exporta una copia</strong><small>${backup.last ? `${plural(backup.pending, "entrenamiento", "entrenamientos")} sin copia` : `Para no perder tus ${backup.pending} entrenamientos`}</small></span></button><button class="backup-later" data-action="snooze-backup" aria-label="Recordar la copia más adelante">${icon("close")}</button></div>` : "";
  const start = active
    ? `<h2 class="ui-group-header">Entrenamiento en curso</h2><button class="ui-group session-card" data-action="resume"><span class="session-card-top"><span><strong>${escapeHtml(activeLabel)}</strong><small>${current ? `${escapeHtml(current.exercise)} · ${index + 1} de ${active.exercises.length}` : "Sin ejercicios"}</small></span>${timer(active.clockStartedAt || active.startedAt, "num")}</span>${active.exercises.length ? `<span class="session-steps" aria-hidden="true">${active.exercises.map((exercise, position) => `<i class="${position === index ? "now" : exercise.status}" style="--share:${exerciseShare(exercise)}"></i>`).join("")}</span>` : ""}</button><button class="ui-button" data-action="resume">${icon("play")}Continuar entrenamiento</button>`
    : planned || `<button class="ui-button" data-action="new-session">Empezar entrenamiento</button>`;
  const otherActions = active ? `<div class="ui-group ui-group-end"><button class="ui-row ui-row-link" data-action="new-session"><span class="ui-row-icon">${icon("add")}</span><span class="ui-row-main">Empezar otro entrenamiento</span></button><button class="ui-row ui-row-danger" data-action="discard-session"><span class="ui-row-icon">${icon("trash")}</span><span class="ui-row-main">Descartar el entrenamiento en curso</span></button></div>` : "";
  renderShell(`<section class="screen ui-screen home-screen"><header class="ui-title"><h1>Sterk</h1><p>${today}</p></header>${update}${backupNote}${homeDashboard(sessions, start, active || planned ? 1 : 3)}${otherActions}</section>`, "home");
}

function renderBuilder() {
  const catalog = storage.getExerciseCatalog();
  const target = state.builderFor ? routines.find(state.builderFor.id)?.days[state.builderFor.day] : null;
  const present = new Set((state.adding ? state.session.exercises : target?.exercises || []).map((item) => item.exerciseId));
  const visible = catalog.filter((exercise) => !present.has(exercise.id));
  const groups = [...new Set(visible.map((exercise) => exercise.muscleGroup))];
  const selected = selectedExercises();
  // `source` distingue la fila de la lista completa de la de los más usados, que no ofrece archivar.
  const rows = (items, source = "catalog") => items.map((exercise) => {
    const isSelected = state.builderSelection.includes(exercise.id);
    const image = EXERCISE_IMAGES[exercise.id];
    return `<article class="catalog-item ${image ? 'illustrated' : ''} ${isSelected ? 'selected' : ''}" data-key="${escapeHtml(exercise.id)}" data-${source}-id="${escapeHtml(exercise.id)}" ${matchesExercise(exercise, state.builderQuery) ? '' : 'hidden'}><button class="catalog-select" data-select-exercise="${escapeHtml(exercise.id)}" aria-pressed="${isSelected}"><span class="catalog-thumbnail${image ? '' : ' image-pending'}">${image ? `<img src="${image}" alt="" loading="lazy">` : icon('barbell')}</span><span class="catalog-copy"><strong>${escapeHtml(exercise.name)}</strong><small>${escapeHtml(CATEGORY_LABELS[exercise.category])}</small></span>${checkMark()}</button>${exercise.custom && source === "catalog" ? `<button class="catalog-archive" data-archive-exercise="${escapeHtml(exercise.id)}" aria-label="Archivar ${escapeHtml(exercise.name)}">${icon('archive')}</button>` : ''}</article>`;
  }).join('');
  // UX-03: primero, los que más se usan. La lista completa sigue debajo, por grupo muscular.
  const frequent = frequentExercises(storage.getEntries(), 6).map((id) => visible.find((exercise) => exercise.id === id)).filter(Boolean);
  const often = frequent.length ? `<section class="frequent-exercises" data-key="frequent" ${state.builderQuery ? "hidden" : ""}><div class="ui-group">${rows(frequent, "frequent")}</div><h2 class="ui-group-header">Todos los ejercicios</h2></section>` : "";
  const missing = !visible.some((exercise) => matchesExercise(exercise, state.builderQuery));
  const adding = state.adding || Boolean(target), back = target ? "Rutina" : state.adding ? "Entrenamiento" : "Inicio";
  const group = (id) => {
    const items = visible.filter((exercise) => exercise.muscleGroup === id);
    const chosen = items.filter((exercise) => state.builderSelection.includes(exercise.id)).length;
    return `<details class="catalog-group" data-key="${escapeHtml(id)}" data-group="${escapeHtml(id)}" ${state.builderQuery || state.builderOpen?.[id] ? 'open' : ''} ${items.some((exercise) => matchesExercise(exercise, state.builderQuery)) ? '' : 'hidden'}><summary><strong>${escapeHtml(MUSCLE_GROUPS[id] || id)}</strong><span data-count-label ${state.builderQuery ? 'hidden' : ''}>${chosen ? `${chosen} de ${items.length}` : plural(items.length, 'ejercicio', 'ejercicios')}</span>${icon('down')}</summary><div class="ui-fold"><div class="ui-fold-in">${rows(items)}</div></div></details>`;
  };
  renderShell(`<section class="screen ui-screen builder-screen"><nav class="ui-nav"><button class="ui-back" data-action="cancel-builder">${icon('left')}<span>${back}</span></button></nav><header class="ui-title"><h1>${adding ? 'Añadir ejercicios' : 'Nuevo entrenamiento'}</h1>${target ? `<p>${escapeHtml(target.name)}</p>` : ""}</header>${adding ? "" : routines.builder()}<label class="ui-search"><span class="visually-hidden">Buscar ejercicio</span>${icon('search')}<input id="exercise-search" type="search" placeholder="Buscar en español o inglés" value="${escapeHtml(state.builderQuery)}" autocomplete="off"></label>
  ${often}<div class="ui-group grouped-catalog"><p class="ui-empty" id="search-empty" ${missing ? '' : 'hidden'}>No hay ningún ejercicio con ese nombre.</p>${groups.map(group).join('')}</div>
  <details class="ui-group custom-exercise"><summary>${icon('add')}<span data-custom-label>${escapeHtml(customLabel(missing))}</span></summary><div class="ui-fold"><div class="ui-fold-in"><form id="custom-exercise-form"><label>Nombre<input name="name" required maxlength="50" autocomplete="off" value="${escapeHtml(state.builderQuery)}"></label><label>Grupo muscular<select name="muscleGroup">${Object.entries(MUSCLE_GROUPS).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label><label>Categoría<select name="category">${CATEGORY_ORDER.map((id) => `<option value="${id}">${CATEGORY_LABELS[id]}</option>`).join('')}</select></label><label class="ui-switch"><span><strong>Con el peso del cuerpo</strong><small>El peso que anotes será solo el añadido.</small></span><input type="checkbox" name="bodyweight"></label><button class="ui-pill" type="submit">Guardar ejercicio</button></form></div></div></details>
  <footer class="ui-dock ${selected.length ? '' : 'out'}" ${selected.length ? '' : 'inert'}><button class="ui-dock-side" data-action="show-selection" aria-haspopup="dialog"><span><span class="num" data-roll>${selected.length}</span> ${selected.length === 1 ? 'ejercicio' : 'ejercicios'}</span>${icon('up')}</button><button class="ui-dock-main" data-action="start-session">${adding ? 'Añadir' : 'Empezar'}</button></footer></section>`);
}

// Lo elegido se ordena y se quita desde una hoja, sin empujar el catálogo hacia abajo.
function openSelection() {
  const dialog = document.createElement("dialog");
  dialog.className = "selection-sheet";
  dialog.setAttribute("aria-label", "Tu selección");
  const draw = () => {
    const selected = selectedExercises();
    dialog.innerHTML = `<h2 tabindex="-1" autofocus>Tu selección</h2><div class="sheet-scroll ui-group" data-scroll>${selected.map((exercise, index) => `<div class="selected-row" data-key="${escapeHtml(exercise.id)}"><span class="num">${index + 1}</span><strong>${escapeHtml(exercise.name)}</strong><button data-move-exercise="${index}" data-direction="-1" ${index === 0 ? 'disabled' : ''} aria-label="Subir ${escapeHtml(exercise.name)}">${icon('up')}</button><button data-move-exercise="${index}" data-direction="1" ${index === selected.length - 1 ? 'disabled' : ''} aria-label="Bajar ${escapeHtml(exercise.name)}">${icon('down')}</button><button data-remove-exercise="${escapeHtml(exercise.id)}" aria-label="Quitar ${escapeHtml(exercise.name)}">${icon('close')}</button></div>`).join('')}</div><button class="ui-button" data-action="start-session">${state.builderFor ? 'Añadir a la rutina' : state.adding ? 'Añadir al entrenamiento' : 'Empezar entrenamiento'}</button><button class="ui-button-plain" data-close>Seguir eligiendo</button>`;
  };
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-close]")) return dialog.close();
    if (event.target.closest("[data-action]")) { dialog.close(); return handleClick(event); }
    if (!event.target.closest("[data-move-exercise], [data-remove-exercise]")) return;
    handleClick(event);
    if (selectedExercises().length) reorder(dialog, ".selected-row", draw); else dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove());
  draw(); document.body.append(dialog); showSheet(dialog);
}

// UX-02: pantalla de ejercicio con aspecto de lista de iOS (docs/design-principles.md).
// Series contadas de una entrada en una línea: el peso no se repite si no cambia («185 × 11, 9, 8 · 190 × 6»).
function setsLine(entry) {
  const bodyweight = isBodyweight(entry);
  const line = (items) => items.filter(countsPart).reduce((groups, part) => {
    const last = groups.at(-1);
    if (last?.weight === part.weight) last.reps.push(part.reps); else groups.push({ weight: part.weight, reps: [part.reps] });
    return groups;
  }, []).map(({ weight, reps }) => loadText(weight, reps.join(", "), bodyweight)).join(" · ");
  const sets = entrySets(entry), sided = sets.filter((set) => set.sides);
  const whole = line(sets.filter((set) => !set.sides));
  return [whole, ...SIDES.map((side) => { const text = line(sided.map((set) => set.sides[side])); return text && `${side === "left" ? "I" : "D"} ${text}`; })].filter(Boolean).join(" · ");
}

// UI-05: bajo las series, las últimas veces que se hizo el ejercicio, para decidir el peso sin salir del entrenamiento.
function pastSessions(history) {
  const rows = history.map((entry) => [entry, setsLine(entry)]).filter(([, text]) => text).slice(0, 4);
  return rows.length ? `<h2 class="ui-group-header">Últimas veces</h2><div class="ui-group">${rows.map(([entry, text]) => `<div class="ui-row past-row"><span class="ui-muted">${formatDayMonth(entry.recordedAt)}</span><span class="ui-value num">${text}</span></div>`).join("")}</div>` : "";
}

function renderExercise() {
  const current = draft();
  if (!current) return renderEmptySession();
  const history = storage.getExerciseHistory(current.exerciseId, current.exercise).filter((entry) => entry.sessionId !== state.session.id);
  const previous = history[0] || null;
  const previousSets = previous ? entrySets(previous) : null;
  const exercises = state.session.exercises;
  const index = state.exerciseIndex;
  const done = current.sets.filter((set) => parts(set).every(countsPart)).length;
  const total = current.sets.length;
  const statusLabel = { registered: "registrado", skipped: "omitido", pending: "pendiente" };
  const steps = exercises.map((exercise, position) => `<button data-key="step-${position}" data-jump="${position}" style="--share:${exerciseShare(exercise)}" class="${position === index ? "now" : exercise.status}" ${position === index ? 'aria-current="step"' : ""} aria-label="${position + 1}. ${escapeHtml(exercise.exercise)}, ${statusLabel[exercise.status] || exercise.status}"></button>`).join("");
  const details = [escapeHtml(MUSCLE_GROUPS[current.muscleGroup] || current.muscleGroup), `<span data-roll>${done}</span> de ${total} ${total === 1 ? "serie" : "series"}`];
  if (current.status === "skipped") details.push("omitido");
  else if (!previous) details.push("primera vez");
  // Lo que pide la rutina o la propuesta del asistente de la que sale este ejercicio.
  if (current.target?.repsMax) details.push(`objetivo ${repsText(current.target)}`);
  const raise = current.target?.raise ? `<p class="ex-raise">${icon("trend")}<span>${stepText(current.target.raise)} más: la última vez completaste todas las series.</span></p>` : "";
  const before = exercises[index - 1], after = exercises[index + 1];
  const dateLabel = inputDate(state.session.startedAt) === todayInputDate() ? "" : `${formatDate(state.session.startedAt)} · `;
  renderShell(`<section class="screen exercise-screen ex"><header class="ex-nav"><button class="ex-back" data-action="leave-session" aria-label="Volver al inicio">${icon("left")}<span>${escapeHtml(categoryLabel(uniqueCategories(exercises)))}</span></button><span class="ex-clock">${dateLabel}<span data-roll>${index + 1}</span> de ${exercises.length} · ${timer(state.session.clockStartedAt || state.session.startedAt, "num")}</span><span class="ex-actions">${assistant.active() ? `<button class="ex-more" data-view="assistant" aria-label="Preguntar al asistente">${icon("chat", true)}</button>` : ""}<button class="ex-more" data-action="exercise-menu" aria-label="Opciones del entrenamiento" aria-haspopup="dialog">${icon("more")}</button></span></header><nav class="ex-steps" aria-label="Ejercicios del entrenamiento">${steps}</nav><div class="ex-body" data-key="exercise-${index}-${escapeHtml(current.exerciseId)}"><div class="ex-heading"><h1>${escapeHtml(current.exercise)}</h1><p>${details.join(" · ")}</p>${raise}</div>${techniqueRow(current)}<div class="ex-cols" aria-hidden="true"><span>Serie</span><span>Anterior</span><span>${isBodyweight(current) ? "+ " : ""}${weightUnit()}</span><span>Reps</span><span></span></div><div class="ex-group ${current.status === "skipped" ? "skipped" : ""}" role="list" aria-label="Series">${current.sets.map((set, position) => renderSetRows(set, position, previousSets, isBodyweight(current))).join("")}<button class="ex-add" data-key="add-set" data-action="add-set">${icon("plus")}<span>Añadir serie</span></button></div><p class="ex-note" id="weight-help">Desliza un número para ajustarlo o tócalo para escribir.</p>${pastSessions(history)}</div><footer class="ui-dock ex-bar">${before ? `<button class="ui-dock-side ex-bar-prev" data-action="previous">${icon("left")}<span>${escapeHtml(before.exercise)}</span></button>` : ""}${after ? `<button class="ui-dock-main ex-bar-next" data-action="next"><span>${escapeHtml(after.exercise)}</span>${icon("right")}</button>` : `<button class="ui-dock-main ex-bar-next" data-action="finish-session"><span>Finalizar</span></button>`}</footer></section>`);
  mountTechnique();
}

// Técnica (VIS-01): animación del ejercicio, plegada por defecto para no ocupar sitio entre series. Queda
// abierta o cerrada mientras dure la app (no se guarda). El vídeo se conserva entre renderizados para que
// no vuelva a empezar con cada toque, y se elige el del modo de color actual.
let techniqueVideo = null;
function techniqueRow(current) {
  if (!EXERCISE_ANIMATIONS[current.exerciseId]) return "";
  return `<details class="ex-technique" ${state.techniqueOpen ? "open" : ""}><summary>Ver técnica${icon("technique")}${icon("down")}</summary><div class="ui-fold"><div class="ui-fold-in"><div class="ex-technique-media" data-keep data-technique="${escapeHtml(current.exerciseId)}" data-label="Animación de ${escapeHtml(current.exercise)}"></div><p class="ex-technique-note">En azul, los músculos que trabajan: más intenso, los principales.</p></div></div></details>`;
}
function mountTechnique() {
  const slot = app.querySelector?.("[data-technique]");
  if (!slot || !slot.closest("details")?.open) { techniqueVideo?.pause(); return; }
  const animation = EXERCISE_ANIMATIONS[slot.dataset.technique];
  const dark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const src = new URL(dark ? animation.dark : animation.light, location.href).href;
  if (techniqueVideo?.src !== src) {
    techniqueVideo?.remove(); // al cambiar de modo de color, el vídeo nuevo sustituye al anterior
    techniqueVideo = document.createElement("video");
    techniqueVideo.muted = true; techniqueVideo.loop = true; techniqueVideo.playsInline = true;
    techniqueVideo.setAttribute("muted", ""); techniqueVideo.setAttribute("playsinline", "");
    techniqueVideo.src = src;
  }
  techniqueVideo.setAttribute("aria-label", slot.dataset.label);
  // Con movimiento reducido no arranca sola: se reproduce con sus controles.
  const still = Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  techniqueVideo.controls = still;
  if (techniqueVideo.parentNode !== slot) slot.append(techniqueVideo);
  if (!still) techniqueVideo.play()?.catch(() => {});
}
globalThis.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (state.view === "exercise") mountTechnique(); });

// Menú ⋯: acciones de la sesión y del ejercicio. Sus botones usan los mismos manejadores que la pantalla.
function openExerciseMenu() {
  const current = draft();
  if (!current) return;
  const item = (action, label, name) => `<button class="ui-row" data-action="${action}"><span class="ui-row-icon">${icon(name)}</span><span class="ui-row-main">${label}</span></button>`;
  const exerciseItems = [
    item("toggle-unilateral", current.unilateral ? "Registrar sin lados" : "Registrar por lado", "sides"),
    current.unilateral ? item("copy-sides", "Copiar el lado izquierdo al derecho", "copy") : "",
    current.sets.length > 1 ? item("copy-first-weight", "Copiar el peso de la primera serie", "copy") : "",
    current.sets.length > 1 ? item("remove-set", "Eliminar la última serie", "trash") : "",
    item("skip", current.status === "skipped" ? "Recuperar este ejercicio" : "Omitir este ejercicio", current.status === "skipped" ? "restore" : "skip"),
  ].join("");
  const dialog = document.createElement("dialog");
  dialog.className = "action-sheet";
  dialog.setAttribute("aria-label", "Opciones del entrenamiento");
  dialog.innerHTML = `<div class="ui-group">${item("add-exercises", "Añadir ejercicio", "add")}${item("manage-session", "Editar entrenamiento", "edit")}${item("finish-session", "Finalizar entrenamiento", "flag")}</div><div class="ui-group">${exerciseItems}</div><button class="ui-button-plain" data-close>Cancelar</button>`;
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-close]")) return dialog.close();
    if (!event.target.closest("[data-action]")) return;
    dialog.close();
    handleClick(event);
  });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  showSheet(dialog);
}

// UX-02: al dejar un ejercicio con alguna serie o lado marcado, se registra; sin nada marcado sigue pendiente.
function commitCurrentExercise() {
  if (state.view !== "exercise" || !state.session) return false;
  const current = draft();
  if (!current || current.status !== "pending" || !current.sets.some((set) => parts(set).some((part) => part.completed))) return false;
  registerExercise(current);
  showToast("Ejercicio registrado");
  return true;
}

// Guarda las series marcadas del ejercicio como una entrada del historial; no cambia de pantalla.
function registerExercise(current = draft()) {
  const now = new Date();
  const sets = current.sets.map((set) => structuredClone(set));
  const previousEntry = current.entryId ? storage.getEntries().find((entry) => entry.id === current.entryId) : null;
  const recordedAt = previousEntry?.recordedAt || dateTimeOnWorkoutDate(now, state.session.startedAt);
  const recordedDate = new Date(recordedAt);
  const entry = { id: current.entryId || uid(), sessionId: state.session.id, recordedAt, date: recordedDate.toLocaleDateString("es-CO"), time: recordedDate.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }), exerciseId: current.exerciseId, exercise: current.exercise, muscleGroup: current.muscleGroup, category: current.category, ...(current.bodyweight ? { bodyweight: true } : {}), unilateral: current.unilateral, sets, trackingMode: "set" };
  storage.saveWorkoutEntry(entry);
  current.sets = sets;
  current.entryId = entry.id;
  current.status = "registered";
  persistSession();
}

// Registro al completar la última serie: guarda en el momento y, tras ver la marca, pasa al siguiente ejercicio pendiente.
const NEXT_EXERCISE_MS = 620;
function saveExercise() {
  const current = draft();
  if (!current.sets.some((set) => parts(set).some((part) => part.completed))) { showToast("Marca al menos una serie o lado"); return; }
  registerExercise(current);
  showToast("Ejercicio registrado");
  const pending = state.session.exercises.map((item, index) => ({ item, index })).filter(({ item }) => item.status === "pending");
  const next = pending.find(({ index }) => index > state.exerciseIndex) || pending[0];
  if (!next) return render();
  render();
  // El registro ya está guardado; solo se espera para cambiar de pantalla. Si mientras tanto se toca otra cosa, no se cambia.
  const sessionId = state.session.id, index = state.exerciseIndex;
  afterPause(NEXT_EXERCISE_MS, () => {
    const same = state.view === "exercise" && state.session?.id === sessionId && state.exerciseIndex === index && draft()?.status === "registered";
    if (same && !document.querySelector("dialog[open]") && !app.querySelector(".scrubbing")) goToExercise(next.index);
  });
}

function completeSession() {
  const entries = storage.getEntries().filter((entry) => entry.sessionId === state.session.id);
  const durationSeconds = elapsedSeconds(state.session.clockStartedAt || state.session.startedAt);
  const endedAt = new Date(new Date(state.session.startedAt).getTime() + durationSeconds * 1000);
  const categoryTags = uniqueCategories(entries);
  const label = categoryLabel(categoryTags);
  const summary = { id: state.session.id, categoryTags, categoryLabel: label, startedAt: state.session.startedAt, endedAt: endedAt.toISOString(), durationSeconds, durationMinutes: Math.max(1, Math.round(durationSeconds / 60)), ...entryTotals(entries), skippedCount: state.session.exercises.filter((item) => item.status === "skipped").length, ...(state.session.plan ? { plan: state.session.plan } : {}) };
  const key = categoryKey(categoryTags);
  const previousSession = storage.getCompletedSessions().filter((item) => categoryKey(item.categoryTags || [item.routineId].filter(Boolean)) === key && new Date(item.startedAt) < new Date(summary.startedAt)).sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt)).at(-1) || null;
  // MET-03: el volumen se compara solo en los ejercicios que están en los dos entrenamientos, y cada ejercicio, con su última vez.
  const all = storage.getEntries(), startedAt = new Date(summary.startedAt);
  const shared = previousSession && sharedVolume(entries, all.filter((entry) => entry.sessionId === previousSession.id));
  const exercises = compareEntries(entries, all.filter((entry) => entry.sessionId !== summary.id && new Date(entry.recordedAt) < startedAt));
  storage.saveCompletedSession(summary);
  storage.clearActiveSession();
  state.completion = { summary, repeated: Boolean(previousSession), shared, exercises };
  state.view = "complete";
  render();
}

function renderComplete() {
  const { summary, repeated, shared, exercises } = state.completion;
  // Con pesos convertidos, dos volúmenes iguales pueden diferir en unos decimales.
  const difference = shared && (Math.abs(shared.now - shared.before) < 0.5 ? 0 : shared.now - shared.before);
  const label = summary.categoryLabel || "Entrenamiento";
  const stats = [["barbell", "Ejercicios", formatTotal(summary.exerciseCount)], ["stack", "Series", formatTotal(summary.setCount)], ["repeat", "Repeticiones", formatTotal(summary.repCount)], ["timer", "Duración", formatDuration(summary.durationSeconds)], ...(summary.skippedCount ? [["skip", "Omitidos", formatTotal(summary.skippedCount)]] : [])];
  const top = Math.max(shared?.now || 0, shared?.before || 0, 1);
  const comparison = !repeated
    ? `<p class="complete-delta">Es tu primer entrenamiento de ${escapeHtml(label)}.</p>`
    : !shared || !(shared.now + shared.before)
      ? `<p class="complete-delta">${shared ? "Sin peso que comparar con" : "No repites ningún ejercicio de"} tu anterior entrenamiento de ${escapeHtml(label)}.</p>`
      : `<div class="complete-compare"><span class="today">Hoy</span><i class="today" style="--share:${shared.now / top}"></i><strong class="num today">${formatVolume(shared.now)}</strong><span>Anterior</span><i style="--share:${shared.before / top}"></i><strong class="num">${formatVolume(shared.before)}</strong></div><p class="complete-delta">${difference > 0 ? icon("trend") : ""}<span><strong class="num">${difference ? `${difference > 0 ? "+" : "−"}${volumeText(Math.abs(difference))}` : "Mismo volumen"}</strong> en ${shared.exercises === 1 ? "el ejercicio que repites" : `los ${shared.exercises} ejercicios que repites`} de tu anterior entrenamiento de ${escapeHtml(label)}</span></p>`;
  renderShell(`<section class="screen ui-screen complete-screen"><div class="complete-mark">${checkMark()}</div><header class="ui-title ui-title-center"><h1>Entrenamiento guardado</h1><p>${escapeHtml(label)} · ${formatDate(summary.startedAt)}</p></header><div class="ui-group ui-pad complete-hero"><span class="chart-label">Volumen</span><strong class="chart-hero num"><span data-count="${shownVolume(summary.volume)}">${formatVolume(summary.volume)}</span> <small>${weightUnit()}</small></strong>${comparison}</div>${comparisonList(exercises)}<div class="ui-group ui-group-gap">${stats.map(([name, title, value]) => `<div class="ui-row" data-sequence><span class="ui-row-lead">${icon(name)}${title}</span><span class="ui-value num">${value}</span></div>`).join("")}</div>${assistant.active() ? `<div class="ui-group ui-group-gap" data-sequence><button class="ui-row ui-row-link" data-assistant-ask="Analiza el entrenamiento que acabo de terminar. ¿Qué hago distinto la próxima vez?"><span class="ui-row-icon">${icon("chat", true)}</span><span class="ui-row-main">Analizar con el asistente</span></button></div>` : ""}<button class="ui-button" data-action="home" data-sequence>Volver al inicio</button></section>`);
  if (renderedView !== state.view) playSummary(app);
}

function sessionMetadata(session, entries) {
  const categoryTags = session.categoryTags?.length ? session.categoryTags : uniqueCategories(entries.length ? entries : [{ category: session.routineId }]);
  return { categoryTags, label: session.categoryLabel || categoryLabel(categoryTags) || session.routine || "Entrenamiento" };
}

// HIST-03: las sesiones finalizadas con el formato antiguo (routineId y durationMinutes) no guardan
// los totales; se calculan al mostrarlas con entryTotals, sin escribirlos.
// MET-01: las series se cuentan siempre de las entradas, porque hasta 1.9.2 el total guardado incluía las de
// 0 repeticiones (y el setCount de cada entrada las sigue incluyendo). Los datos guardados no se modifican;
// los demás totales no cambian con esa regla y conservan el valor guardado.
function sessionTotals(session, entries) {
  const totals = entryTotals(entries);
  return { ...Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, Number.isFinite(session[key]) ? session[key] : value])), setCount: totals.setCount, skippedCount: Number.isFinite(session.skippedCount) ? session.skippedCount : 0 };
}

function getHistorySessions() {
  const entries = storage.getEntries();
  const completed = storage.getCompletedSessions();
  const activeSessionId = storage.getActiveSession()?.id;
  const completedIds = new Set(completed.map((session) => session.id));
  const result = completed.map((session) => { const sessionEntries = entries.filter((entry) => entry.sessionId === session.id); return { ...session, ...sessionMetadata(session, sessionEntries), ...sessionTotals(session, sessionEntries), durationSeconds: session.durationSeconds ?? Math.max(0, Number(session.durationMinutes || 0) * 60), entries: sessionEntries, synthetic: false }; });
  const orphanGroups = new Map();
  // HIST-02: las entradas sin sesión (historial V0) siempre se muestran; sin sesión activa, activeSessionId también es undefined.
  entries.filter((entry) => !entry.sessionId || (entry.sessionId !== activeSessionId && !completedIds.has(entry.sessionId))).forEach((entry) => {
    const key = entry.sessionId || `legacy:${entry.category}:${entry.date || entry.recordedAt?.slice(0, 10)}`;
    if (!orphanGroups.has(key)) orphanGroups.set(key, []);
    orphanGroups.get(key).push(entry);
  });
  orphanGroups.forEach((group, id) => {
    const sorted = group.sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
    const first = sorted[0];
    const categoryTags = uniqueCategories(group);
    result.push({ id, categoryTags, label: categoryLabel(categoryTags), startedAt: first.recordedAt, endedAt: sorted.at(-1).recordedAt, durationSeconds: 0, ...entryTotals(group), skippedCount: 0, entries: group, synthetic: true });
  });
  return result.filter((session) => session.entries.length).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
}

function renderHistory() {
  const sessions = getHistorySessions();
  const matchCategory = (session) => state.historyFilter === "all" || (state.historyFilter === "mixed" ? session.categoryTags.length > 1 : session.categoryTags.length === 1 && session.categoryTags[0] === state.historyFilter);
  const visible = sessions.filter((session) => matchCategory(session) && searchText([session.label, ...session.entries.map((entry) => entry.exercise)].join(" ")).includes(searchText(state.historyQuery).trim()));
  const months = new Map();
  visible.forEach((session) => {
    const key = capitalize(new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(new Date(session.startedAt)));
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(session);
  });
  const weekday = (value) => new Intl.DateTimeFormat("es-CO", { weekday: "short" }).format(new Date(value)).replace(".", "");
  const row = (session) => `<button class="ui-row history-row" data-history-session="${escapeHtml(session.id)}" aria-label="${escapeHtml(`${session.label}, ${formatDate(session.startedAt)}, ${volumeText(session.volume)}, ${plural(session.exerciseCount, "ejercicio", "ejercicios")} · ${plural(session.setCount, "serie", "series")}`)}"><span class="history-day"><strong class="num">${new Date(session.startedAt).getDate()}</strong><small>${weekday(session.startedAt)}</small></span><span class="ui-row-main"><span class="ui-row-top"><strong>${escapeHtml(session.label)}</strong><span class="num">${volumeText(session.volume)}</span></span><span class="ui-row-top"><small>${session.entries.slice(0, 3).map((entry) => escapeHtml(entry.exercise)).join(" · ")}${session.entries.length > 3 ? ` · +${session.entries.length - 3}` : ""}</small><small class="ui-muted">${plural(session.setCount, "serie", "series")}</small></span></span></button>`;
  const results = [...months].map(([month, items]) => `<section class="history-month"><h2 class="ui-group-header"><span>${escapeHtml(month)}</span><span>${plural(items.length, "entrenamiento", "entrenamientos")}</span></h2><div class="ui-group">${items.map(row).join("")}</div></section>`).join("") || `<p class="ui-empty">No hay entrenamientos con ese filtro o búsqueda.</p>`;
  renderShell(`<section class="screen ui-screen history-screen"><header class="ui-title"><h1>Historial</h1>${sessions.length ? `<p>${plural(sessions.length, "entrenamiento", "entrenamientos")}</p>` : ""}</header>${sessions.length ? `<label class="ui-search"><span class="visually-hidden">Buscar ejercicio</span>${icon("search")}<input id="history-search" type="search" placeholder="Buscar ejercicio" value="${escapeHtml(state.historyQuery)}" autocomplete="off"></label>${segmented("Filtrar entrenamientos", "data-history-filter", [["all", "Todos"], ["push", "Push"], ["pull", "Pull"], ["legs", "Legs"], ["mixed", "Mixtos"]], state.historyFilter)}<div id="history-results">${results}</div>` : `<div class="ui-blank">${icon("history", true)}<p>Todavía no hay entrenamientos guardados. Cuando termines el primero, aparecerá aquí.</p></div>`}</section>`, "history");
}

function renderHistoryDetail() {
  const session = getHistorySessions().find((item) => item.id === state.historySessionId);
  if (!session) { state.view = "history"; return render(); }
  const entries = session.entries.sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  const when = capitalize(new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(session.startedAt)));
  const figures = [...(session.durationSeconds ? [[formatDuration(session.durationSeconds), "Duración"]] : []), [formatVolume(session.volume), `Volumen · ${weightUnit()}`], [formatTotal(session.setCount), "Series"]];
  // UI-05: las series van en columnas, no una por fila; a partir de cuatro pasan a otra línea.
  const cell = (bodyweight) => (set, index) => `<div role="listitem" aria-label="Serie ${index + 1}, ${setDescription(set, bodyweight)}">${parts(set).map((part, side) => `<strong class="num${countsPart(part) ? "" : " off"}">${set.sides ? `<small>${side ? "D" : "I"}</small>` : ""}${loadText(part.weight, part.reps, bodyweight)}</strong>`).join("")}<span>${set.completed === false && !parts(set).some((part) => part.completed) ? "Pendiente" : `Serie ${index + 1}`}</span></div>`;
  // LOAD-02: un peso convertido es más largo («I 102,06 × 12») y no cabe en tres columnas.
  const columns = ({ sets }, bodyweight) => {
    const longest = Math.max(...sets.flatMap((set) => parts(set).map((part) => loadText(part.weight, part.reps, bodyweight).length + (set.sides ? 2 : 0))));
    return Math.min(sets.length === 4 || longest > 11 ? 2 : 3, sets.length);
  };
  const exercise = (entry) => `<h2 class="ui-group-header"><span>${escapeHtml(entry.exercise)} · ${escapeHtml(MUSCLE_GROUPS[entry.muscleGroup] || entry.muscleGroup)}</span><span class="ui-header-end">${entry.volume ? `<span class="num">${volumeText(entry.volume)}</span>` : ""}${entry.id == null ? "" : `<button class="ui-link ui-header-action" data-edit-entry="${escapeHtml(entry.id)}" aria-label="Corregir ${escapeHtml(entry.exercise)}">Corregir</button>`}</span></h2><div class="ui-group sets-grid" role="list" style="--cols:${columns(entry, isBodyweight(entry))}">${entry.sets.map(cell(isBodyweight(entry))).join("")}</div>`;
  renderShell(`<section class="screen ui-screen history-detail-screen"><nav class="ui-nav"><button class="ui-back" data-view="history">${icon("left")}<span>Historial</span></button></nav><header class="ui-title"><h1>${escapeHtml(session.label)}</h1><p>${when} · ${formatTime(session.startedAt)}</p></header>${metricsRow(figures)}<button class="ui-button" data-action="repeat-session">${icon("repeat")}Repetir entrenamiento</button>${entries.map(exercise).join("")}<h2 class="ui-group-header">Fecha del entrenamiento</h2><form id="history-date-form" class="ui-group"><div class="ui-row"><label for="history-date" class="visually-hidden">Fecha del entrenamiento</label><input id="history-date" name="date" type="date" value="${inputDate(session.startedAt)}" max="${todayInputDate()}" required><button class="ui-pill" type="submit">Guardar</button></div></form><p class="ui-group-footer">Cámbiala si registraste este entrenamiento otro día. La duración no cambia.</p><div class="ui-group ui-group-end"><button class="ui-row ui-row-link" data-action="save-as-routine"><span class="ui-row-icon">${icon("stack")}</span><span class="ui-row-main">Guardar como rutina</span></button><button class="ui-row ui-row-danger" data-action="delete-session"><span class="ui-row-icon">${icon("trash")}</span><span class="ui-row-main">Eliminar entrenamiento</span></button></div></section>`, "history");
}

const historySession = () => getHistorySessions().find((item) => item.id === state.historySessionId);
const inOrder = (entries) => [...entries].sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));

// HIST-01: el resto de la app (récords, gráficas, «Anterior») se calcula de los registros, así que se corrige sola.
function editHistoryEntry(id) {
  const session = historySession(), entry = session?.entries.find((item) => String(item.id) === id);
  if (!entry) return;
  const change = (sets, message) => {
    try { storage.updateHistoryEntry(entry.id, sets); } catch (error) { return notice(error.message, "No se guardó el cambio"); }
    if (!historySession()) state.view = "history";
    render(); showToast(message);
  };
  openHistoryEditor({ entry, last: session.entries.length === 1, onSave: (sets) => change(sets, "Entrenamiento corregido"), onRemove: () => change(null, session.entries.length === 1 ? "Entrenamiento eliminado" : "Ejercicio quitado") });
}

// UX-01: repetir un entrenamiento empieza otro con los mismos ejercicios y los últimos valores de cada uno, sin nada marcado.
function repeatSession() {
  const session = historySession(), seen = new Set();
  const exercises = session ? inOrder(session.entries).filter((entry) => !seen.has(entry.exerciseId) && seen.add(entry.exerciseId)) : [];
  if (exercises.length) beginSession(() => exercises.map((entry) => newExerciseDraft({ ...entry, id: entry.exerciseId, name: entry.exercise })));
}

// UX-01: el catálogo del constructor sirve también para elegir los ejercicios de un día de una rutina.
function openRoutineCatalog(id, day) {
  Object.assign(state, { builderFor: { id, day }, adding: false, builderSelection: [], builderQuery: "", view: "builder" });
  render("push");
}
function closeRoutineCatalog() {
  Object.assign(state, { builderFor: null, builderSelection: [], builderQuery: "", view: "routine" });
  render("pop");
}

function renderSettings() {
  renderShell(`<section class="screen ui-screen settings-screen">${settingsDashboard(getHistorySessions(), storage.getExerciseCatalog().filter((exercise) => exercise.custom).length, state.snapshots, assistant.settings(), storage.getRoutines().length, backupStatus(getHistorySessions(), storage.getSettings()))}</section>`, "settings");
}

// UX-01 e IA-01: las rutinas funcionan sin el asistente; el asistente las crea y las cambia, siempre con un toque de la persona.
const routines = createRoutines({ storage, state, render, showToast, getSessions: getHistorySessions, begin: beginSession, ask, uid, askAssistant: (text) => assistant.open(text), canAsk: () => assistant.active(), openCatalog: openRoutineCatalog });
const assistant = createAssistant({ app, storage, state, render, showToast, getSessions: getHistorySessions, routines, showSession: updateSession });
function renderAssistant() {
  if (!assistant.active()) { state.view = "home"; return render(); }
  const from = state.assistantFrom;
  renderShell(assistantPushed() ? assistant.screen(from, ASSISTANT_BACK[from]) : assistant.screen(), "assistant");
}
function renderRoutine() {
  const screen = routines.screen();
  if (!screen) { state.view = "home"; return render(); }
  renderShell(screen);
}

// DATA-03: copias automáticas. state.snapshots es null hasta cargarlas y "unavailable" si fallan.
const snapshots = createSnapshots({ storage, version: APP_VERSION, describe: () => ({ sessions: getHistorySessions().length }) });
state.snapshots = null;

async function refreshSnapshots() {
  try { state.snapshots = await snapshots.list(); } catch { state.snapshots = "unavailable"; }
  if (state.view === "settings") render();
}

function restoreSnapshot(id) {
  const snapshot = Array.isArray(state.snapshots) ? state.snapshots.find((item) => item.id === id) : null;
  if (!snapshot) return;
  ask({ title: `¿Restaurar la copia del ${formatDate(snapshot.createdAt)}?`, text: "Reemplazará tus datos actuales. Antes se guardará una copia de ellos para poder deshacerlo.", action: "Restaurar", danger: true }, async () => {
    try {
      await snapshots.restore(id);
      await refreshSnapshots();
      goHome();
      showToast("Copia restaurada");
    } catch (error) {
      notice(error.message, "No se restauró la copia");
      await refreshSnapshots();
      render();
    }
  });
}

function renderProgress() {
  const before = chartState(app);
  renderShell(`<section class="screen ui-screen progress-screen">${progressDashboard(getHistorySessions(), state)}</section>`, "progress");
  morphChart(app, before);
}

function openProgressPicker() {
  const options = exerciseOptions(getHistorySessions());
  const dialog = document.createElement("dialog");
  dialog.className = "progress-picker-dialog";
  dialog.setAttribute("aria-labelledby", "progress-picker-title");
  dialog.innerHTML = `<h2 id="progress-picker-title" tabindex="-1" autofocus>Elegir ejercicio</h2><label class="ui-search">${icon("search")}<input type="search" placeholder="Buscar ejercicio" aria-label="Buscar ejercicio" autocomplete="off"></label><div class="ui-group sheet-scroll" data-scroll>${options.map((exercise, index) => `<button class="ui-row" data-exercise="${escapeHtml(exercise.id)}" data-search="${escapeHtml(searchText(exercise.name))}" ${state.progressExercise === exercise.id ? 'aria-current="true"' : ''}><span class="ui-row-main"><strong>${escapeHtml(exercise.name)}</strong>${index < 4 ? '<small>Reciente</small>' : ''}</span>${state.progressExercise === exercise.id ? icon("done") : ""}</button>`).join("")}</div><p class="ui-empty" data-no-results hidden>Sin resultados.</p><button class="ui-button-plain" data-close>Cancelar</button>`;
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-close]")) return dialog.close();
    const choice = event.target.closest("[data-exercise]");
    if (!choice) return;
    state.progressExercise = choice.dataset.exercise;
    state.progressSide = null;
    dialog.close(); renderProgress();
  });
  dialog.querySelector("input").addEventListener("input", (event) => {
    const query = searchText(event.target.value).trim();
    const buttons = dialog.querySelectorAll("[data-exercise]");
    buttons.forEach((button) => { button.hidden = !button.dataset.search.includes(query); });
    dialog.querySelector("[data-no-results]").hidden = [...buttons].some((button) => !button.hidden);
  });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  showSheet(dialog);
}

function openProgressInfo() {
  const dialog = document.createElement("dialog");
  dialog.className = "progress-info-dialog";
  dialog.setAttribute("aria-labelledby", "progress-info-title");
  dialog.innerHTML = `<h2 id="progress-info-title" tabindex="-1" autofocus>Cómo leer tu progreso</h2><div class="sheet-scroll" data-scroll><section><h3>Rendimiento estimado</h3><p>Combina el peso y las repeticiones de tu mejor serie completada. Se estima con <strong>peso × (1 + repeticiones ÷ 30)</strong>; es una referencia para comparar sesiones, no una prueba real de repetición máxima.</p></section><section><h3>Volumen</h3><p>Suma peso × repeticiones de todas las series completadas del ejercicio. Mide trabajo realizado y puede cambiar si haces más o menos series.</p></section><section><h3>Repeticiones</h3><p>Suma las repeticiones completadas. Úsala junto con el peso y el volumen.</p></section><section><h3>Récords</h3><p>Destaca el mejor rendimiento estimado, la mayor carga, el máximo de repeticiones y el mayor volumen dentro del periodo elegido.</p></section><section><h3>Series por grupo</h3><p>Agrupa las series completadas por músculo. Los registros izquierdo y derecho se mantienen separados en el análisis por ejercicio.</p></section></div><button class="ui-button" data-close>Entendido</button>`;
  dialog.addEventListener("click", (event) => { if (event.target.closest("[data-close]")) dialog.close(); });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  showSheet(dialog);
}

// UI-01: al cambiar de vista (también al empezar la sesión) se vuelve arriba; los renderizados dentro de una misma vista conservan la posición.
let renderedView = null, renderedPlace = null;
function draw() {
  setWeightUnit(storage.getSettings().weightUnit); // LOAD-02: también tras restaurar una copia o borrar los datos
  if (state.view === "progress") renderProgress();
  if (state.view === "home") renderHome();
  if (state.view === "builder") renderBuilder();
  if (state.view === "exercise") renderExercise();
  if (state.view === "complete") renderComplete();
  if (state.view === "history") renderHistory();
  if (state.view === "history-detail") renderHistoryDetail();
  if (state.view === "settings") renderSettings();
  if (state.view === "assistant") renderAssistant();
  if (state.view === "routine") renderRoutine();
  const place = state.view === "exercise" ? `exercise-${state.exerciseIndex}` : state.view, moved = renderedPlace !== null && place !== renderedPlace;
  renderedPlace = place;
  if (state.view !== renderedView) {
    renderedView = state.view; window.scrollTo(0, 0);
    if (state.view === "assistant") return assistant.showLatest();
  }
  if (moved) focusHeading();
}
// A11Y-01: el botón que se tocó ya no existe en la pantalla nueva; sin esto, VoiceOver se queda sin sitio. El título anuncia dónde se está,
// también al pasar solo al siguiente ejercicio.
function focusHeading() {
  // Una hoja que se está cerrando devuelve el foco al botón que la abrió, que ya no existe: se espera a que termine.
  const dialog = document.querySelector("dialog[open]");
  if (dialog) { dialog.addEventListener("close", focusHeading, { once: true }); return; }
  const heading = app.querySelector("h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus({ preventScroll: true });
}
// UI-03: cambiar de vista se anima si el navegador lo permite; dentro de la misma vista solo se actualiza lo que cambió.
function render(kind) { transition(kind || transitionKind(renderedView, state.view), draw); }

function updateTimers() {
  document.querySelectorAll("[data-session-start]").forEach((element) => {
    const text = formatDuration(elapsedSeconds(element.dataset.sessionStart));
    if (element.closest?.(".session-card")) roll(element, text, 1); else element.textContent = text;
  });
}
// UI-01: cada aviso se ve 2,5 s; si llega otro antes, el plazo empieza de nuevo.
const TOAST_MS = 2500;
let toastSequence = 0;
function showToast(message) { const current = ++toastSequence; toast.innerHTML = `${icon("done")}<span>${escapeHtml(message)}</span>`; toast.classList.add("visible"); window.setTimeout(() => { if (current === toastSequence) toast.classList.remove("visible"); }, TOAST_MS); }
function goToExercise(index) {
  const target = Math.max(0, Math.min(index, state.session.exercises.length - 1));
  const direction = Math.sign(target - state.exerciseIndex), sameView = renderedView === "exercise";
  if (target !== state.exerciseIndex) commitCurrentExercise();
  state.exerciseIndex = target;
  persistSession();
  render();
  if (direction && sameView) slideIn(app.querySelector(".ex-body"), direction);
  window.scrollTo({ top: 0, behavior: "smooth" });
}
// DATA-04: anota la fecha de la copia. Si las preferencias no se pueden leer o escribir, la copia ya está hecha y vale igual.
function noteBackup(date) {
  const time = new Date(date || NaN).getTime();
  if (Number.isNaN(time)) return;
  try { storage.saveSettings({ lastBackupAt: new Date(Math.min(time, Date.now())).toISOString(), backupSnoozedAt: null }); } catch { /* solo se pierde el recordatorio */ }
}
async function exportData() {
  const data = storage.exportData(), result = await deliverBackup(data);
  if (result === "cancelled") return;
  noteBackup(data.exportedAt);
  if (state.view === "home" || state.view === "settings") render();
  showToast(result === "shared" ? "Copia compartida" : "Copia exportada");
}

app.addEventListener("submit", (event) => {
  if (assistant.handleSubmit(event)) return;
  if (event.target.id === "history-date-form") {
    event.preventDefault();
    const localDate = String(new FormData(event.target).get("date") || "");
    if (!localDate || localDate > todayInputDate()) return notice("Elige una fecha válida que no esté en el futuro.", "No se cambió la fecha");
    const session = getHistorySessions().find((item) => item.id === state.historySessionId);
    storage.changeSessionDate(state.historySessionId, localDate, session?.entries.map((entry) => entry.id));
    if (session?.synthetic) state.view = "history";
    renderHistoryDetail();
    showToast("Fecha actualizada");
    return;
  }
  if (event.target.id !== "custom-exercise-form") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const name = String(data.get("name") || "").trim();
  if (!name) return;
  try {
    const exercise = { id: `custom-${uid()}`, name, muscleGroup: data.get("muscleGroup"), category: data.get("category"), ...(data.get("bodyweight") ? { bodyweight: true } : {}) };
    storage.saveCustomExercise(exercise);
    state.builderSelection.push(exercise.id);
    state.builderQuery = "";
   
    render();
    showToast("Ejercicio creado");
  } catch (error) { notice(error.message, "No se creó el ejercicio"); }
});

// Al omitir o recuperar un ejercicio se pasa al siguiente pendiente, si queda alguno.
function afterSkip() {
  persistSession();
  const pending = state.session.exercises.map((item, index) => ({ item, index })).filter(({ item }) => item.status === "pending");
  const next = pending.find(({ index }) => index > state.exerciseIndex) || pending[0];
  if (next) goToExercise(next.index); else render();
}

app.addEventListener("click", handleClick);
app.addEventListener("keydown", assistant.handleKey);
// Las hojas (menú, selección) viven fuera de #app y reenvían aquí sus toques.
function handleClick(event) {
  const historyFilter = event.target.closest("[data-history-filter]");
  if (historyFilter) { state.historyFilter = historyFilter.dataset.historyFilter; renderHistory(); return fadeIn(app.querySelector("#history-results")?.children); }
  const progressMetric = event.target.closest("[data-progress-metric]");
  if (progressMetric) { state.progressMetric = progressMetric.dataset.progressMetric; return renderProgress(); }
  const progressSide = event.target.closest("[data-progress-side]");
  if (progressSide) { state.progressSide = progressSide.dataset.progressSide; return renderProgress(); }
  const unitButton = event.target.closest("[data-weight-unit]");
  if (unitButton) { storage.saveSettings({ weightUnit: unitButton.dataset.weightUnit }); return render(); }
  const periodButton = event.target.closest("[data-period]");
  if (periodButton) { state.progressPeriod = periodButton.dataset.period; return renderProgress(); }
  const viewButton = event.target.closest("[data-view]");
  if (viewButton) {
    const view = viewButton.dataset.view, back = viewButton.classList?.contains("ui-back");
    // Al volver del asistente, el entrenamiento se lee de nuevo: puede haber cambiado con una propuesta aplicada.
    if (view === "exercise") return resumeSession();
    if (view === "assistant" && !back) assistant.enter();
    state.view = view;
    return render(back ? "pop" : undefined);
  }
  if (assistant.handleClick(event) || routines.handleClick(event)) return;
  const restoreButton = event.target.closest("[data-restore-snapshot]");
  if (restoreButton) { restoreSnapshot(restoreButton.dataset.restoreSnapshot); return; }
  const archiveButton = event.target.closest("[data-archive-exercise]");
  if (archiveButton) { const id = archiveButton.dataset.archiveExercise; ask({ title: "¿Archivar este ejercicio?", text: "Dejará de aparecer al crear entrenamientos. El historial no se eliminará.", action: "Archivar", danger: true }, () => { storage.archiveCustomExercise(id); state.builderSelection = state.builderSelection.filter((item) => item !== id); render(); }); return; }
  const selectButton = event.target.closest("[data-select-exercise]");
  if (selectButton) { const id = selectButton.dataset.selectExercise; state.builderSelection = state.builderSelection.includes(id) ? state.builderSelection.filter((item) => item !== id) : [...state.builderSelection, id]; return render(); }
  const removeButton = event.target.closest("[data-remove-exercise]");
  if (removeButton) { state.builderSelection = state.builderSelection.filter((id) => id !== removeButton.dataset.removeExercise); return render(); }
  const moveButton = event.target.closest("[data-move-exercise]");
  if (moveButton) { const from = Number(moveButton.dataset.moveExercise); const to = from + Number(moveButton.dataset.direction); if (to >= 0 && to < state.builderSelection.length) [state.builderSelection[from], state.builderSelection[to]] = [state.builderSelection[to], state.builderSelection[from]]; return render(); }
  const historyButton = event.target.closest("[data-history-session]");
  if (historyButton) { state.historySessionId = historyButton.dataset.historySession; state.view = "history-detail"; return render(); }
  const entryButton = event.target.closest("[data-edit-entry]");
  if (entryButton) return editHistoryEntry(entryButton.dataset.editEntry);
  if (handleSessionClick(event)) return;
  const setButton = event.target.closest("[data-toggle-set]");
  if (setButton) {
    const set = draft().sets[Number(setButton.dataset.toggleSet)];
    const side = setButton.dataset.side;
    const wasCompleted = side ? set.sides[side].completed : parts(set).every((part) => part.completed);
    if (side) set.sides[side].completed = !wasCompleted;
    else parts(set).forEach((part) => { part.completed = !wasCompleted; });
    markEdited(); persistSession();
    if (!wasCompleted && draft().sets.every((item) => parts(item).every(countsPart))) saveExercise(); else render();
    if (!wasCompleted) sweep(app.querySelector(`[data-key="set-${setButton.dataset.toggleSet}-${side || "both"}"]`));
    return;
  }
  const jumpButton = event.target.closest("[data-jump]");
  if (jumpButton) return goToExercise(Number(jumpButton.dataset.jump));
  const editWeight = event.target.closest("[data-edit-weight]");
  if (editWeight) { const set = editablePart(Number(editWeight.dataset.editWeight), editWeight.dataset.side); openWeightPicker(set.weight, (weight) => { set.weight = weight; markEdited(); persistSession(); render(); }); return; }
  const editReps = event.target.closest("[data-edit-reps]");
  if (editReps) { const set = editablePart(Number(editReps.dataset.editReps), editReps.dataset.side); openRepsPicker(set.reps, (reps) => { set.reps = reps; markEdited(); persistSession(); render(); }); return; }
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "progress-info") openProgressInfo();
  if (action === "progress-picker") openProgressPicker();
  if (action === "show-selection") openSelection();
  if (action === "new-session") {
    replaceSession(() => { state.adding = false; state.builderFor = null; state.builderQuery = ""; state.builderSelection = []; state.view = "builder"; render(); });
  }
  if (action === "cancel-builder") { if (state.builderFor) closeRoutineCatalog(); else if (state.adding) { state.adding = false; state.view = "exercise"; render(); } else goHome(); }
  if (action === "start-session") { if (state.builderFor) {
    const selected = selectedExercises();
    if (!selected.length) return;
    const left = routines.addExercises(state.builderFor.day, selected);
    closeRoutineCatalog();
    if (left) notice(`Un día admite hasta 15 ejercicios. ${left === 1 ? "Quedó 1 sin añadir." : `Quedaron ${left} sin añadir.`}`, "No cabían todos"); else showToast(selected.length === 1 ? "Ejercicio añadido" : "Ejercicios añadidos");
  } else if (state.adding) { const selected = selectedExercises(); if (!selected.length) return; const first = state.session.exercises.length; state.session.exercises.push(...selected.map(newExerciseDraft)); state.adding = false; state.view = "exercise"; goToExercise(first); } else startSession(); }
  if (action === "resume") resumeSession();
  if (action === "home" || action === "leave-session") { commitCurrentExercise(); goHome(); }
  if (action === "discard-session") ask({ title: "¿Descartar el entrenamiento?", text: "Se borra la sesión en curso con sus registros. No se puede deshacer.", action: "Descartar", danger: true }, () => { const active = storage.getActiveSession(); if (active) storage.deleteSession(active.id); storage.clearActiveSession(); goHome(); showToast("Entrenamiento descartado"); });
  if (action === "add-set") { const previous = draft().sets.at(-1) || { weight: startingWeight(), reps: 10 }; draft().sets.push(resetSet(previous)); markEdited(); persistSession(); render(); }
  if (action === "remove-set" && draft().sets.length > 1) {
    const remove = () => { draft().sets.pop(); markEdited(); persistSession(); render(); };
    if (parts(draft().sets.at(-1)).some((part) => part.completed)) ask({ title: "¿Eliminar la última serie?", text: "Está marcada como hecha; se borran sus datos.", action: "Eliminar", danger: true }, remove); else remove();
  }
  if (action === "copy-first-weight") { const first = draft().sets[0]; draft().sets.forEach((set) => { if (set.sides) SIDES.forEach((side) => { set.sides[side].weight = first.sides[side].weight; }); else set.weight = first.weight; }); markEdited(); persistSession(); render(); }
  if (action === "previous") goToExercise(state.exerciseIndex - 1);
  if (action === "next") goToExercise(state.exerciseIndex + 1);
  if (action === "skip") {
    const current = draft();
    if (current.status === "skipped") { current.status = "pending"; afterSkip(); }
    else if (current.entryId) ask({ title: "¿Omitir este ejercicio?", text: "Se elimina su registro de esta sesión.", action: "Omitir", danger: true }, () => { storage.deleteWorkoutEntry(current.entryId); current.entryId = null; current.status = "skipped"; afterSkip(); });
    else { current.status = "skipped"; afterSkip(); }
  }
  if (action === "delete-session") ask({ title: "¿Eliminar este entrenamiento?", text: "Se borra completo, con todas sus series. No se puede deshacer.", action: "Eliminar", danger: true }, () => { const session = getHistorySessions().find((item) => item.id === state.historySessionId); if (session) storage.deleteSession(session.id, session.entries.map((entry) => entry.id)); state.view = "history"; render(); showToast("Entrenamiento eliminado"); });
  if (action === "repeat-session") repeatSession();
  if (action === "save-as-routine") { const session = historySession(); if (session) routines.createFromEntries(session.label, inOrder(session.entries)); }
  if (action === "snooze-backup") { storage.saveSettings({ backupSnoozedAt: new Date().toISOString() }); render(); showToast("Te lo recordaremos en una semana"); }
  if (action === "export") exportData().catch((error) => notice(error.message, "No se exportó la copia"));
  if (action === "import") importInput.click();
  if (action === "clear-data") ask({ title: "¿Borrar todos los datos?", text: "Se eliminan el historial, el entrenamiento en curso, las rutinas, los ejercicios propios y las preferencias de este dispositivo. No se puede deshacer.", action: "Borrar todo", danger: true }, () => { storage.clearAll(); assistant.reset(); goHome(); showToast("Todos los datos fueron eliminados"); });
  if (action === "update-app") location.reload();
}

importInput.addEventListener("change", async () => {
  const file = importInput.files[0];
  if (!file) return;
  // DATA-01: el respaldo se lee y valida entero antes de pedir confirmación; si falla, nada cambia.
  try {
    let backup;
    try { backup = JSON.parse(await file.text()); } catch { throw new Error("No se pudo leer el archivo: no es un respaldo de Sterk o está incompleto. No se modificó ningún dato."); }
    storage.validateBackup(backup);
    ask({ title: "¿Restaurar esta copia?", text: "Reemplazará el historial, la sesión activa, las rutinas y las preferencias actuales.", action: "Restaurar", danger: true }, () => {
      try { storage.importData(backup); noteBackup(backup.exportedAt); goHome(); showToast("Respaldo restaurado"); }
      catch (error) { notice(error.message, "No se restauró la copia"); render(); }
    });
  }
  catch (error) { notice(error.message, "No se restauró la copia"); render(); }
  finally { importInput.value = ""; }
});

if ("serviceWorker" in navigator) window.addEventListener("load", async () => {
  const registration = await navigator.serviceWorker.register("./service-worker.js");
  registration.addEventListener("updatefound", () => { const worker = registration.installing; worker?.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) { state.updateWaiting = true; if (state.view === "home") render(); } }); });
});

bindWeightControl(app,
  (button) => fromPounds(editablePart(Number(button.dataset.editWeight), button.dataset.side).weight),
  (button, weight) => {
    editablePart(Number(button.dataset.editWeight), button.dataset.side).weight = toPounds(weight);
    markEdited(); persistSession();
    const jump = app.querySelector(`[data-jump="${state.exerciseIndex}"]`);
    if (jump) { jump.classList.remove("registered", "skipped"); jump.classList.add("pending"); }
  });
bindRepsControl(app,
  (button) => editablePart(Number(button.dataset.editReps), button.dataset.side).reps,
  (button, reps) => {
    editablePart(Number(button.dataset.editReps), button.dataset.side).reps = reps;
    markEdited(); persistSession();
    const jump = app.querySelector(`[data-jump="${state.exerciseIndex}"]`);
    if (jump) { jump.classList.remove("registered", "skipped"); jump.classList.add("pending"); }
  });
// Una acción bloqueada porque hay datos ilegibles no debe pasar en silencio.
window.addEventListener("error", (event) => {
  if (event.error?.name !== "StorageReadError") return;
  event.preventDefault();
  notice(event.error.message, "Acción bloqueada");
  render();
});
bindChart(app);
bindFolds(app);
window.setInterval(updateTimers, 1000);
storage.checkData();
render();
// DATA-03: pedir almacenamiento persistente y guardar la copia de esta versión sin retrasar el inicio.
navigator.storage?.persisted?.().then((persisted) => persisted || navigator.storage.persist()).catch(() => {});
snapshots.ensureVersionSnapshot().catch(() => {}).finally(refreshSnapshots);
