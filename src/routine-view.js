// UX-01 e IA-02: rutinas guardadas en Inicio, al crear un entrenamiento y en su propia pantalla. Las reglas están en routines.js.
import { escapeHtml, formatNumber } from "./format.js";
import { icon } from "./icons.js";
import { currentRoutine, exerciseDraft, lastDone, nextDay, resolveDays, targetText, timeOf } from "./routines.js";
import { parts } from "./sets.js";
import { openSheet } from "./sheet.js";

const chevron = () => `<span class="ui-chevron">${icon("right")}</span>`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const BACK = { home: "Inicio", builder: "Nuevo entrenamiento", assistant: "Asistente" };

function ago(value) {
  const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((midnight(new Date()) - midnight(new Date(value))) / 864e5);
  return days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`;
}

// `begin(crearBorradores, plan)` empieza la sesión y pregunta antes si hay otra en curso; `askAssistant(texto)` abre el chat con ese texto escrito.
export function createRoutines({ storage, state, render, showToast, getSessions, begin, ask, askAssistant = () => {}, canAsk = () => false, uid }) {
  const find = (id) => storage.getRoutines().find((routine) => routine.id === id) || null;
  const lastEntry = (id, name) => storage.getLastExerciseEntry(id, name, storage.getActiveSession()?.id);
  const draftOf = (item) => exerciseDraft(item, lastEntry(item.exerciseId, item.exercise), timeOf(item.since));

  function createExercise(exercise) {
    const id = `custom-${uid()}`;
    storage.saveCustomExercise({ id, ...exercise });
    return id;
  }

  // Guarda los días de una propuesta. Con `previous`, sustituye sus días y conserva su identificador para no perder por dónde iba.
  function save({ name, days }, previous = null) {
    const now = new Date().toISOString();
    const dated = resolveDays(days, createExercise).map((day) => ({ ...day, exercises: day.exercises.map((item) => ({ ...item, since: now })) }));
    // Dos rutinas con el mismo nombre no se podrían distinguir al pedir cambios.
    const names = new Set(storage.getRoutines().map((routine) => routine.name.toLocaleLowerCase()));
    let label = name;
    for (let copy = 2; !previous && names.has(label.toLocaleLowerCase()); copy += 1) label = `${name} ${copy}`;
    return storage.saveRoutine({ ...(previous || { id: uid(), createdAt: now }), name: previous?.name || label, days: dated, updatedAt: now });
  }

  // Empieza un entrenamiento suelto, sin guardarlo como rutina: valen los pesos propuestos.
  function startOnce(plan, onStart) {
    return begin(() => resolveDays(plan.days.slice(0, 1), createExercise)[0].exercises.map((item) => exerciseDraft(item, lastEntry(item.exerciseId, item.exercise), Infinity)), null, onStart);
  }

  function startDay(id, index) {
    const routine = find(id), day = routine?.days[index];
    if (day?.exercises.length) begin(() => day.exercises.map(draftOf), { id, day: index });
  }

  function open(id) {
    // Si el chat se abrió desde esta rutina, volver a ella no cambia su origen: los dos «volver» no pueden apuntarse entre sí.
    if (state.view !== "assistant" || state.assistantFrom !== "routine") state.routineFrom = Object.hasOwn(BACK, state.view) ? state.view : "home";
    state.routineId = id;
    state.view = "routine";
    render();
  }

  const row = (routine) => `<button class="ui-row" data-routine="${escapeHtml(routine.id)}"><span class="ui-row-main"><strong>${escapeHtml(routine.name)}</strong><small>${plural(routine.days.length, "día", "días")} · ${escapeHtml(routine.days.map((day) => day.name).join(", "))}</small></span>${chevron()}</button>`;

  // Peso con el que empezaría hoy cada ejercicio: el de la rutina o, si ya se usó, el último.
  function today(item) {
    const draft = draftOf(item), known = item.weight || lastEntry(item.exerciseId, item.exercise);
    return { target: targetText({ ...item, weight: null }), weight: known ? `${formatNumber(parts(draft.sets[0])[0].weight)} lb` : "", raise: draft.target.raise ? ` · sube ${formatNumber(draft.target.raise)} lb` : "" };
  }
  // UI-05: en Inicio, el día que toca muestra sus ejercicios con lo que hay que hacer, no solo los tres primeros nombres.
  function planList(items) {
    const shown = items.length > 7 ? items.slice(0, 6) : items;
    return `<span class="plan-list">${shown.map((item) => { const { target, weight } = today(item); return `<span><span>${escapeHtml(item.exercise)}</span><span class="num">${escapeHtml([target, weight].filter(Boolean).join(" · "))}</span></span>`; }).join("")}${items.length > shown.length ? `<span>y ${items.length - shown.length} más</span>` : ""}</span>`;
  }
  function exerciseRow(item, day, index) {
    const { target, weight, raise } = today(item);
    return `<button class="ui-row" data-action="routine-exercise" data-day="${day}" data-position="${index}"><span class="ui-row-main"><strong>${escapeHtml(item.exercise)}</strong><small>${escapeHtml(target + raise)}</small></span>${weight ? `<span class="ui-value num">${weight}</span>` : ""}${chevron()}</button>`;
  }

  function screen() {
    const routine = find(state.routineId);
    if (!routine) return null;
    const sessions = getSessions(), next = nextDay(routine, sessions);
    const day = (item, index) => {
      const done = lastDone(routine, index, sessions);
      const canStart = item.exercises.length > 0;
      const start = canStart && index === next ? `<button class="ui-button" data-action="routine-start" data-day="${index}">Empezar ${escapeHtml(item.name)}</button>` : "";
      const startRow = canStart && index !== next ? `<button class="ui-row ui-row-link" data-action="routine-start" data-day="${index}"><span class="ui-row-icon">${icon("technique")}</span><span class="ui-row-main">Empezar ${escapeHtml(item.name)}</span></button>` : "";
      return `<section data-key="day-${index}"><h2 class="ui-group-header"><span>Día ${index + 1} · ${escapeHtml(item.name)}</span><span>${index === next ? "Te toca" : done ? `Hecho ${ago(done)}` : ""}</span></h2><div class="ui-group">${item.exercises.map((exercise, position) => exerciseRow(exercise, index, position)).join("") || `<p class="ui-row ui-muted">Sin ejercicios</p>`}${startRow}</div>${start}</section>`;
    };
    return `<section class="screen ui-screen routine-screen"><nav class="ui-nav"><button class="ui-back" data-view="${state.routineFrom || "home"}">${icon("left")}<span>${BACK[state.routineFrom] || BACK.home}</span></button></nav><header class="ui-title"><h1>${escapeHtml(routine.name)}</h1><p>Toca un ejercicio para cambiar su objetivo.</p></header>${routine.days.map(day).join("")}<div class="ui-group ui-group-end">${canAsk() ? `<button class="ui-row ui-row-link" data-action="routine-ask"><span class="ui-row-icon">${icon("chat", true)}</span><span class="ui-row-main">Cambiar con el asistente</span></button>` : ""}<button class="ui-row ui-row-link" data-action="routine-rename"><span class="ui-row-icon">${icon("edit")}</span><span class="ui-row-main">Cambiar el nombre</span></button><button class="ui-row ui-row-danger" data-action="routine-delete"><span class="ui-row-icon">${icon("trash")}</span><span class="ui-row-main">Eliminar rutina</span></button></div></section>`;
  }

  // Edita un ejercicio de la rutina. Un peso nuevo vale a partir de ahora; si no cambia, siguen mandando los últimos registros.
  function editExercise(day, index) {
    const routine = find(state.routineId), item = routine?.days[day]?.exercises[index];
    if (!item) return;
    const last = lastEntry(item.exerciseId, item.exercise), current = item.weight || last ? parts(draftOf(item).sets[0])[0].weight : "";
    const field = (name, label, value, mode, extra = "") => `<label>${label}<input name="${name}" type="number" inputmode="${mode}" min="0" value="${value ?? ""}" ${extra}></label>`;
    const dialog = openSheet({ className: "routine-sheet", title: item.exercise, body: `<form class="sheet-form"><div class="sheet-pair">${field("sets", "Series", item.sets, "numeric", 'min="1" max="10" required')}${field("weight", "Peso (lb)", current, "decimal", 'max="2000" step="any" placeholder="Sin definir"')}</div><div class="sheet-pair">${field("repsMin", "Repeticiones, mínimo", item.repsMin, "numeric", 'min="1" max="100" required')}${field("repsMax", "Repeticiones, máximo", item.repsMax, "numeric", 'min="1" max="100" required')}</div><button class="ui-button" type="submit">Guardar</button></form><button class="ui-button-plain ui-row-danger" data-remove>Quitar de la rutina</button><button class="ui-button-plain" data-close>Cancelar</button>` });
    const update = (change, message) => {
      const fresh = structuredClone(find(routine.id));
      if (!fresh) return dialog.close();
      change(fresh.days[day].exercises);
      storage.saveRoutine(fresh);
      dialog.close(); render(); showToast(message);
    };
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.target), value = (name) => Number(data.get(name)) || null;
      const reps = [value("repsMin"), value("repsMax")].map((number) => number || item.repsMax);
      const weight = value("weight"), changed = weight !== (Number(current) || null);
      update((exercises) => { exercises[index] = { ...exercises[index], sets: value("sets") || item.sets, repsMin: Math.min(...reps), repsMax: Math.max(...reps), ...(changed ? { weight, since: new Date().toISOString() } : {}) }; }, "Rutina actualizada");
    });
    dialog.addEventListener("click", (event) => { if (event.target.closest("[data-remove]")) update((exercises) => exercises.splice(index, 1), "Ejercicio quitado"); });
  }

  function rename() {
    const routine = find(state.routineId);
    if (!routine) return;
    const dialog = openSheet({ className: "routine-sheet", title: "Nombre de la rutina", body: `<form class="sheet-form"><label>Nombre<input name="name" type="text" maxlength="60" required autocomplete="off" value="${escapeHtml(routine.name)}"></label><button class="ui-button" type="submit">Guardar</button></form><button class="ui-button-plain" data-close>Cancelar</button>` });
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = String(new FormData(event.target).get("name") || "").trim();
      if (!name) return;
      storage.saveRoutine({ ...find(routine.id), name });
      dialog.close(); render();
    });
  }

  return {
    find, save, startOnce, open, screen, lastEntry, createExercise,
    // Inicio: el día que toca, listo para empezar. Vacío si no hay rutinas.
    home() {
      const sessions = getSessions(), routine = currentRoutine(storage.getRoutines(), sessions);
      if (!routine) return "";
      const index = nextDay(routine, sessions), day = routine.days[index];
      if (!day.exercises.length) return "";
      return `<h2 class="ui-group-header"><span>Te toca</span><span>${escapeHtml(routine.name)}</span></h2><div class="ui-group"><button class="ui-row" data-routine="${escapeHtml(routine.id)}"><span class="ui-row-main"><strong>${escapeHtml(day.name)}</strong>${planList(day.exercises)}</span>${chevron()}</button></div><button class="ui-button" data-action="routine-start" data-routine-id="${escapeHtml(routine.id)}" data-day="${index}">Empezar ${escapeHtml(day.name)}</button><button class="ui-button-plain" data-action="new-session">Elegir otros ejercicios</button>`;
    },
    builder() {
      const routines = storage.getRoutines();
      return routines.length ? `<h2 class="ui-group-header">Tus rutinas</h2><div class="ui-group">${[...routines].reverse().map(row).join("")}</div><h2 class="ui-group-header">Elegir ejercicios</h2>` : "";
    },
    handleClick(event) {
      const target = event.target.closest("[data-routine]");
      if (target) { open(target.dataset.routine); return true; }
      const button = event.target.closest("[data-action]"), action = button?.dataset.action;
      if (!action?.startsWith("routine-")) return false;
      if (action === "routine-start") startDay(button.dataset.routineId || state.routineId, Number(button.dataset.day));
      if (action === "routine-exercise") editExercise(Number(button.dataset.day), Number(button.dataset.position));
      if (action === "routine-rename") rename();
      if (action === "routine-ask") askAssistant(`Cambia mi rutina «${find(state.routineId)?.name || ""}»: `);
      if (action === "routine-delete") ask({ title: "¿Eliminar esta rutina?", text: "Los entrenamientos que ya hiciste con ella se conservan en el historial.", action: "Eliminar", danger: true }, () => {
        storage.deleteRoutine(state.routineId);
        state.view = state.routineFrom === "assistant" ? "assistant" : "home";
        render(); showToast("Rutina eliminada");
      });
      return true;
    },
  };
}
