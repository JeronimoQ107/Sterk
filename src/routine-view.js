// UX-01 e IA-02: rutinas guardadas en Inicio, al crear un entrenamiento y en su propia pantalla. Las reglas están en routines.js.
import { agoText } from "./backup.js";
import { isBodyweight } from "./data.js";
import { escapeHtml, stepText, weightText } from "./format.js";
import { icon } from "./icons.js";
import { reorder } from "./motion.js";
import { PLAN_LIMITS, currentRoutine, exerciseDraft, itemsFromEntries, lastDone, nextDay, resolveDays, routineItem, targetText, timeOf } from "./routines.js";
import { parts } from "./sets.js";
import { openSheet } from "./sheet.js";
import { fromPounds, shownStep, shownWeight, toPounds, weightUnit } from "./units.js";

const chevron = () => `<span class="ui-chevron">${icon("right")}</span>`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const BACK = { home: "Inicio", builder: "Nuevo entrenamiento", assistant: "Asistente", "history-detail": "Entrenamiento" };

// `begin(crearBorradores, plan)` empieza la sesión y pregunta antes si hay otra en curso; `askAssistant(texto)` abre el chat con ese texto escrito.
// `openCatalog(rutina, día)` abre el catálogo para añadir ejercicios a ese día; al terminar, app.js llama a `addExercises`.
export function createRoutines({ storage, state, render, showToast, getSessions, begin, ask, askAssistant = () => {}, canAsk = () => false, openCatalog = () => {}, uid }) {
  const find = (id) => storage.getRoutines().find((routine) => routine.id === id) || null;
  // TECH-01: al dibujar una rutina entera se lee el historial una sola vez, no una o dos por ejercicio.
  let reading = null;
  const readOnce = (draw) => {
    reading = { entries: storage.getEntries(), active: storage.getActiveSession()?.id };
    try { return draw(); } finally { reading = null; }
  };
  const lastEntry = (id, name) => (reading ? storage.getLastExerciseEntry(id, name, reading.active, reading.entries) : storage.getLastExerciseEntry(id, name, storage.getActiveSession()?.id));
  const draftOf = (item) => exerciseDraft(item, lastEntry(item.exerciseId, item.exercise), timeOf(item.since));

  function createExercise(exercise) {
    const id = `custom-${uid()}`;
    storage.saveCustomExercise({ id, ...exercise });
    return id;
  }

  // Guarda los días de una propuesta. Con `previous`, sustituye sus días y conserva su identificador para no perder por dónde iba.
  function save({ name, days }, previous = null) {
    const now = new Date().toISOString();
    const dated = resolveDays(days, createExercise).map((day, index) => ({ id: previous?.days[index]?.id || uid(), ...day, exercises: day.exercises.map((item) => ({ ...item, since: now })) }));
    return storage.saveRoutine({ ...(previous || { id: uid(), createdAt: now }), name: previous?.name || freeName(name), days: dated, updatedAt: now });
  }

  // Dos rutinas con el mismo nombre no se podrían distinguir al pedir cambios al asistente.
  function freeName(name) {
    const names = new Set(storage.getRoutines().map((routine) => routine.name.toLocaleLowerCase()));
    let label = name;
    for (let copy = 2; names.has(label.toLocaleLowerCase()); copy += 1) label = `${name} ${copy}`;
    return label;
  }

  /* ---------- Rutinas hechas a mano (UX-01, desde 1.19.0) ---------- */

  function saveNew(name, days) {
    const now = new Date().toISOString();
    return storage.saveRoutine({ id: uid(), createdAt: now, updatedAt: now, name: freeName(name), days: days.map((day) => ({ id: uid(), ...day })) });
  }

  // Cambia la rutina abierta sobre una lectura reciente. Los días reciben identificador antes de moverse, para no perder cuál toca.
  function edit(change) {
    const fresh = structuredClone(find(state.routineId));
    if (!fresh) return null;
    fresh.days.forEach((day) => { day.id ||= uid(); });
    change(fresh);
    return storage.saveRoutine({ ...fresh, updatedAt: new Date().toISOString() });
  }

  function create() {
    const options = Array.from({ length: PLAN_LIMITS.days }, (_, index) => `<option value="${index + 1}" ${index === 2 ? "selected" : ""}>${plural(index + 1, "día", "días")}</option>`).join("");
    const dialog = openSheet({ className: "routine-sheet", title: "Nueva rutina", body: `<form class="sheet-form"><label>Nombre<input name="name" type="text" maxlength="${PLAN_LIMITS.name}" required autocomplete="off" placeholder="Por ejemplo, Push Pull Legs"></label><label>Días distintos<select name="days">${options}</select></label><button class="ui-button" type="submit">Crear rutina</button></form><button class="ui-button-plain" data-close>Cancelar</button>` });
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.target), name = String(data.get("name") || "").trim();
      if (!name) return;
      const routine = saveNew(name, Array.from({ length: Number(data.get("days")) || 1 }, (_, index) => ({ name: `Día ${index + 1}`, exercises: [] })));
      dialog.close(); open(routine.id);
    });
  }

  // Guarda un entrenamiento del historial como rutina de un día.
  function createFromEntries(name, entries) {
    const dialog = openSheet({ className: "routine-sheet", title: "Guardar como rutina", body: `<form class="sheet-form"><label>Nombre<input name="name" type="text" maxlength="${PLAN_LIMITS.name}" required autocomplete="off" value="${escapeHtml(name)}"></label><button class="ui-button" type="submit">Guardar rutina</button></form><button class="ui-button-plain" data-close>Cancelar</button>` });
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      const label = String(new FormData(event.target).get("name") || "").trim();
      if (!label) return;
      const routine = saveNew(label, [{ name: label, exercises: itemsFromEntries(entries) }]);
      dialog.close(); open(routine.id); showToast("Rutina guardada");
    });
  }

  // Añade a un día los ejercicios elegidos en el catálogo. Devuelve cuántos no cabían.
  function addExercises(index, exercises) {
    let left = 0;
    edit((routine) => {
      const day = routine.days[index];
      if (!day) return;
      const known = new Set(day.exercises.map((item) => item.exerciseId)), items = exercises.filter((exercise) => !known.has(exercise.id)).map(routineItem);
      const room = Math.max(0, PLAN_LIMITS.exercises - day.exercises.length);
      left = Math.max(0, items.length - room);
      day.exercises.push(...items.slice(0, room));
    });
    return left;
  }

  // Nombre, orden y ejercicios de un día. Los cambios se guardan al hacerlos, igual que en «Tu entrenamiento».
  function editDay(index) {
    const day = () => find(state.routineId)?.days[index];
    if (!day()) return;
    const rows = () => day().exercises.map((item, position) => `<div class="selected-row" data-key="${escapeHtml(item.exerciseId)}"><span class="num">${position + 1}</span><strong>${escapeHtml(item.exercise)}</strong><button type="button" data-move="${position}" data-direction="-1" ${position === 0 ? "disabled" : ""} aria-label="Subir ${escapeHtml(item.exercise)}">${icon("up")}</button><button type="button" data-move="${position}" data-direction="1" ${position === day().exercises.length - 1 ? "disabled" : ""} aria-label="Bajar ${escapeHtml(item.exercise)}">${icon("down")}</button><button type="button" data-remove="${position}" aria-label="Quitar ${escapeHtml(item.exercise)}">${icon("close")}</button></div>`).join("");
    const dialog = openSheet({ className: "routine-sheet", title: `Día ${index + 1}`, body: `<form class="sheet-form sheet-form-list"><label>Nombre<input name="name" type="text" maxlength="${PLAN_LIMITS.name}" required autocomplete="off" value="${escapeHtml(day().name)}"></label><div class="ui-group sheet-scroll" data-scroll data-rows>${rows()}</div><button type="button" class="ui-button-plain" data-add>Añadir ejercicios</button><button class="ui-button" type="submit">Listo</button></form>${find(state.routineId).days.length > 1 ? `<button type="button" class="ui-button-plain ui-row-danger" data-remove-day>Eliminar este día</button>` : ""}` });
    const list = dialog.querySelector("[data-rows]"), draw = () => { list.innerHTML = rows(); list.hidden = !day().exercises.length; };
    draw();
    const saveName = () => {
      const name = dialog.querySelector("[name=name]").value.trim();
      if (name && name !== day()?.name) edit((routine) => { routine.days[index].name = name; });
    };
    dialog.addEventListener("submit", (event) => { event.preventDefault(); dialog.close(); });
    dialog.addEventListener("click", (event) => {
      const move = event.target.closest("[data-move]"), remove = event.target.closest("[data-remove]");
      if (event.target.closest("[data-add]")) { dialog.close(); openCatalog(state.routineId, index); return; }
      if (event.target.closest("[data-remove-day]")) {
        ask({ title: `¿Eliminar ${day().name}?`, text: "Se quita de la rutina con sus ejercicios. Los entrenamientos que ya hiciste se conservan.", action: "Eliminar", danger: true }, () => {
          removed = true;
          edit((routine) => { routine.days.splice(index, 1); });
          dialog.close(); render(); showToast("Día eliminado");
        });
        return;
      }
      if (!move && !remove) return;
      edit((routine) => {
        const { exercises } = routine.days[index];
        if (remove) exercises.splice(Number(remove.dataset.remove), 1);
        else { const from = Number(move.dataset.move), [item] = exercises.splice(from, 1); exercises.splice(from + Number(move.dataset.direction), 0, item); }
      });
      reorder(dialog, ".selected-row", draw);
    });
    let removed = false;
    dialog.addEventListener("close", () => { if (removed || !day()) return; saveName(); if (state.view === "routine") render(); });
  }

  // Empieza un entrenamiento suelto, sin guardarlo como rutina: valen los pesos propuestos.
  function startOnce(plan, onStart) {
    return begin(() => resolveDays(plan.days.slice(0, 1), createExercise)[0].exercises.map((item) => exerciseDraft(item, lastEntry(item.exerciseId, item.exercise), Infinity)), null, onStart);
  }

  function startDay(id, index) {
    const routine = find(id), day = routine?.days[index];
    if (day?.exercises.length) begin(() => day.exercises.map(draftOf), { id, day: index, ...(day.id ? { dayId: day.id } : {}) });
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
    const draft = draftOf(item), first = parts(draft.sets[0])[0].weight, body = isBodyweight(item);
    const known = body ? first > 0 : item.weight || lastEntry(item.exerciseId, item.exercise);
    return { target: targetText({ ...item, weight: null }), weight: known ? `${body ? "+" : ""}${weightText(first)}` : "", raise: draft.target.raise ? ` · sube ${stepText(draft.target.raise)}` : "" };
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
      // Un día sin nombre propio se llama «Día 1»: no se repite el número.
      const title = item.name === `Día ${index + 1}` ? item.name : `Día ${index + 1} · ${item.name}`;
      const when = canStart && index === next ? "Te toca" : done ? `Hecho ${agoText(done)}` : "";
      const add = canStart ? "" : `<button class="ui-row ui-row-link" data-action="routine-add" data-day="${index}"><span class="ui-row-icon">${icon("add")}</span><span class="ui-row-main">Añadir ejercicios</span></button>`;
      return `<section data-key="day-${item.id ? escapeHtml(item.id) : index}"><h2 class="ui-group-header"><span>${escapeHtml(title)}</span><span class="ui-header-end">${when ? `<span>${when}</span>` : ""}<button class="ui-link ui-header-action" data-action="routine-day" data-day="${index}" aria-label="Editar ${escapeHtml(title)}">Editar</button></span></h2><div class="ui-group">${item.exercises.map((exercise, position) => exerciseRow(exercise, index, position)).join("")}${add}${startRow}</div>${start}</section>`;
    };
    const empty = !routine.days.some((item) => item.exercises.length);
    const addDay = routine.days.length < PLAN_LIMITS.days ? `<button class="ui-row ui-row-link" data-action="routine-add-day"><span class="ui-row-icon">${icon("add")}</span><span class="ui-row-main">Añadir un día</span></button>` : "";
    return `<section class="screen ui-screen routine-screen"><nav class="ui-nav"><button class="ui-back" data-view="${state.routineFrom || "home"}">${icon("left")}<span>${BACK[state.routineFrom] || BACK.home}</span></button></nav><header class="ui-title"><h1>${escapeHtml(routine.name)}</h1><p>${empty ? "Elige los ejercicios de cada día." : "Toca un ejercicio para cambiar su objetivo."}</p></header>${routine.days.map(day).join("")}<div class="ui-group ui-group-end">${addDay}${canAsk() ? `<button class="ui-row ui-row-link" data-action="routine-ask"><span class="ui-row-icon">${icon("chat", true)}</span><span class="ui-row-main">Cambiar con el asistente</span></button>` : ""}<button class="ui-row ui-row-link" data-action="routine-rename"><span class="ui-row-icon">${icon("edit")}</span><span class="ui-row-main">Cambiar el nombre</span></button><button class="ui-row ui-row-danger" data-action="routine-delete"><span class="ui-row-icon">${icon("trash")}</span><span class="ui-row-main">Eliminar rutina</span></button></div></section>`;
  }

  // Edita un ejercicio de la rutina. Un peso nuevo vale a partir de ahora; si no cambia, siguen mandando los últimos registros.
  function editExercise(day, index) {
    const routine = find(state.routineId), item = routine?.days[day]?.exercises[index];
    if (!item) return;
    // Se escribe en la unidad que se ve. Lo que no se toca queda como estaba, aunque se vea redondeado (LOAD-02).
    const last = lastEntry(item.exerciseId, item.exercise), current = item.weight || last ? shownWeight(fromPounds(parts(draftOf(item).sets[0])[0].weight)) : "";
    const raise = item.step ? shownStep(item.step) : null, unit = weightUnit(), most = (pounds) => Math.floor(fromPounds(pounds));
    const field = (name, label, value, mode, extra = "") => `<label>${label}<input name="${name}" type="number" inputmode="${mode}" min="0" value="${value ?? ""}" ${extra}></label>`;
    const dialog = openSheet({ className: "routine-sheet", title: item.exercise, body: `<form class="sheet-form"><div class="sheet-pair">${field("sets", "Series", item.sets, "numeric", 'min="1" max="10" required')}${field("weight", `${isBodyweight(item) ? "Peso añadido" : "Peso"} (${unit})`, current, "decimal", `max="${most(PLAN_LIMITS.weight)}" step="any" placeholder="Sin definir"`)}</div><div class="sheet-pair">${field("repsMin", "Repeticiones, mínimo", item.repsMin, "numeric", 'min="1" max="100" required')}${field("repsMax", "Repeticiones, máximo", item.repsMax, "numeric", 'min="1" max="100" required')}</div>${field("step", `Subir al completar todas las series (${unit})`, raise, "decimal", `max="${most(PLAN_LIMITS.step)}" step="any" placeholder="No subir"`)}<button class="ui-button" type="submit">Guardar</button></form><button class="ui-button-plain ui-row-danger" data-remove>Quitar de la rutina</button><button class="ui-button-plain" data-close>Cancelar</button>` });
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
      const pounds = (number) => number && toPounds(number);
      const weight = value("weight"), changed = weight !== (Number(current) || null), step = value("step");
      update((exercises) => { exercises[index] = { ...exercises[index], sets: value("sets") || item.sets, repsMin: Math.min(...reps), repsMax: Math.max(...reps), step: step === raise ? item.step : pounds(step), ...(changed ? { weight: pounds(weight), since: new Date().toISOString() } : {}) }; }, "Rutina actualizada");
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
    find, save, startOnce, open, screen: () => readOnce(screen), lastEntry, createExercise, createFromEntries, addExercises,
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
      const add = `<button class="ui-row ui-row-link" data-action="routine-create"><span class="ui-row-icon">${icon("add")}</span><span class="ui-row-main">Crear una rutina</span></button>`;
      return `<h2 class="ui-group-header">Tus rutinas</h2><div class="ui-group">${[...routines].reverse().map(row).join("")}${add}</div><h2 class="ui-group-header">Elegir ejercicios</h2>`;
    },
    handleClick(event) {
      const target = event.target.closest("[data-routine]");
      if (target) { open(target.dataset.routine); return true; }
      const button = event.target.closest("[data-action]"), action = button?.dataset.action;
      if (!action?.startsWith("routine-")) return false;
      if (action === "routine-start") startDay(button.dataset.routineId || state.routineId, Number(button.dataset.day));
      if (action === "routine-exercise") editExercise(Number(button.dataset.day), Number(button.dataset.position));
      if (action === "routine-create") create();
      if (action === "routine-day") editDay(Number(button.dataset.day));
      if (action === "routine-add") openCatalog(state.routineId, Number(button.dataset.day));
      if (action === "routine-add-day") { edit((routine) => { routine.days.push({ id: uid(), name: `Día ${routine.days.length + 1}`, exercises: [] }); }); render(); }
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
