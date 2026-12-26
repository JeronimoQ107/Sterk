// IA-01: pantalla del asistente, su sección de Ajustes y las conversaciones. Lo que propone (IA-02) solo se guarda o se aplica
// cuando la persona toca el botón de la tarjeta; nunca cambia entrenamientos terminados.
import { ASSISTANT_ERRORS, askAssistant, assistantUrl, checkCode, conversationMessages, replyCost, requestKind } from "./assistant-client.js";
import { PROFILE_NOTES, draftHtml, proposalHtml, readProposal } from "./assistant-cards.js";
import { escapeHtml, formatTotal } from "./format.js";
import { icon } from "./icons.js";
import { canMove } from "./motion.js";
import { applyChanges, partialJson } from "./routines.js";
import { weightUnit } from "./units.js";
import { ask as confirmAction, openSheet } from "./sheet.js";
import { EQUIPMENT, GOALS, liveText, suggestedQuestions, trainingSummary } from "./training-summary.js";

const MAX_QUESTION = 4000; // cabe una rutina pegada
const MAX_TURNS = 20; // conversación que se conserva en el teléfono
const FRESH = 12 * 60 * 60 * 1000; // pasado este tiempo, al volver se empieza otra conversación

/* ---------- Texto de las respuestas ---------- */

const inline = (text) => escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replaceAll("**", "");

// Convierte el formato que usa el asistente (párrafos, negrita, listas y títulos) en HTML. Todo lo demás queda como texto.
// Bajo un título, una lista de «Ejercicio: series» se muestra como las listas agrupadas del resto de la app.
export function renderReply(text) {
  const blocks = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim(), last = blocks.at(-1);
    const heading = /^#{1,6}\s+(.+)$/.exec(line), bullet = /^[-*•]\s+(.+)$/.exec(line), number = /^\d+[.)]\s+(.+)$/.exec(line);
    if (!line) { if (last?.type === "p") blocks.push({ type: "gap" }); }
    else if (heading) blocks.push({ type: "h", text: heading[1].replaceAll("**", "") });
    else if (bullet || number) {
      const type = bullet ? "ul" : "ol";
      if (last?.type === type) last.items.push((bullet || number)[1]); else blocks.push({ type, items: [(bullet || number)[1]] });
    }
    else if (last?.type === "p") last.lines.push(line);
    else blocks.push({ type: "p", lines: [line] });
  }
  return blocks.map((block, index) => {
    if (block.type === "h") return `<h3 class="ui-group-header">${escapeHtml(block.text)}</h3>`;
    if (block.type === "p") return `<p>${block.lines.map(inline).join("<br>")}</p>`;
    if (block.type === "gap") return "";
    const pairs = blocks[index - 1]?.type === "h" ? block.items.map((item) => /^\**([^:*]{2,60}?)\**:\**\s+(.+)$/.exec(item)) : [];
    if (pairs.length && pairs.every(Boolean)) return `<div class="ui-group">${pairs.map(([, name, detail]) => `<div class="ui-row"><span class="ui-row-main"><strong>${escapeHtml(name)}</strong><span class="ui-muted">${inline(detail)}</span></span></div>`).join("")}</div>`;
    return `<${block.type}>${block.items.map((item) => `<li>${inline(item)}</li>`).join("")}</${block.type}>`;
  }).join("");
}

/* ---------- Partes de la pantalla ---------- */

const chevron = () => `<span class="ui-chevron">${icon("right")}</span>`;
const modelName = (model) => (/sonnet/.test(model) ? "Sonnet" : /haiku/.test(model) ? "Haiku" : "");

function profileLabel(profile = {}) {
  const parts = [GOALS[profile.goal], profile.days && `${profile.days} ${profile.days === 1 ? "día" : "días"} por semana`, profile.minutes && `${profile.minutes} min`, EQUIPMENT[profile.equipment], profile.notes].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Objetivo, días, tiempo y molestias";
}

function replyHtml(turn, context) {
  if (turn.draft) return `${renderReply(turn.reply)}${draftHtml(turn.draft.name, turn.draft.input, context.catalog, turn.draft.unit)}`;
  return `${renderReply(turn.reply)}${turn.action ? proposalHtml(turn, context) : ""}`;
}

function turnHtml(turn, last, context) {
  const waiting = turn.status === "pending" && !turn.reply && !turn.draft;
  const failed = turn.status === "error";
  const note = failed ? ASSISTANT_ERRORS[turn.error] || ASSISTANT_ERRORS.unavailable
    : turn.status === "stopped" ? "Respuesta detenida."
    : turn.status === "cut" ? "La respuesta se cortó por ser muy larga." : "";
  const author = turn.status === "done" && modelName(turn.model);
  return `<article class="chat-turn" data-key="turn-${escapeHtml(turn.id)}"><p class="chat-question">${escapeHtml(turn.question)}</p><div class="chat-reply" aria-live="polite" aria-busy="${turn.status === "pending"}">${waiting ? `<p class="chat-waiting">${turn.kind === "routine" ? "Preparando la rutina" : "Pensando"}<i></i><i></i><i></i></p>` : replyHtml(turn, context)}</div>${note ? `<p class="chat-note${failed ? " chat-failed" : ""}" role="status">${escapeHtml(note)}</p>` : ""}${last && (failed || turn.status === "stopped") ? `<button class="ui-pill" data-action="assistant-retry">Reintentar</button>` : ""}${author ? `<p class="chat-note">Respondió ${author}</p>` : ""}</article>`;
}

function when(value) {
  const date = new Date(Number(value));
  return Number.isFinite(+date) ? new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short" }).format(date) : "";
}

function emptyHtml(questions, profile, history) {
  const conversations = history.map(({ id, turns }) => `<button class="ui-row" data-conversation="${escapeHtml(id)}"><span class="ui-row-main"><span class="ui-row-top"><span class="chat-title">${escapeHtml(turns[0].question.slice(0, 120))}</span><span class="ui-muted">${when(turns.at(-1).id)}</span></span></span>${chevron()}</button>`).join("");
  return `<header class="ui-title"><h1>Asistente</h1><p>Pregunta por tu progreso o pídele un entrenamiento, una rutina o un cambio.</p></header>
    <h2 class="ui-group-header">Prueba con</h2>
    <div class="ui-group">${questions.map((question) => `<button class="ui-row ui-row-link" data-assistant-ask="${escapeHtml(question)}"><span class="ui-row-main">${escapeHtml(question)}</span></button>`).join("")}</div>
    <h2 class="ui-group-header">Para afinar las respuestas</h2>
    <div class="ui-group">${profileRow(profile)}</div>
    <p class="ui-group-footer">Al preguntar, Sterk envía a Claude un resumen de tus entrenamientos, tus rutinas y este perfil. Nada cambia en la app hasta que tocas un botón. Puede equivocarse: ante un dolor o una lesión, consulta a un profesional.</p>
    ${conversations ? `<h2 class="ui-group-header">Conversaciones anteriores</h2><div class="ui-group">${conversations}</div>` : ""}`;
}
const profileRow = (profile) => `<button class="ui-row" data-action="assistant-profile"><span class="ui-row-icon">${icon("user")}</span><span class="ui-row-main"><strong>Tu perfil</strong><small>${escapeHtml(profileLabel(profile))}</small></span>${chevron()}</button>`;

/* ---------- Controlador ---------- */

export function createAssistant({ app, storage, state, render, showToast, getSessions, routines, showSession = () => {}, url = assistantUrl(), request = askAssistant, check = checkCode }) {
  // Una respuesta que estaba llegando cuando iOS cerró la app ya no va a terminar.
  let turns = storage.getAssistantChat().map((turn) => (turn.status === "pending" ? { ...turn, status: "error", error: "interrupted" } : turn));
  let running = null, typed = "";
  let undo = null; // lo que había antes del último cambio (sesión o rutina), mientras nadie lo haya vuelto a tocar
  let hidden = false; // la app pasó a segundo plano mientras respondía
  globalThis.document?.addEventListener?.("visibilitychange", () => { if (document.visibilityState === "hidden") hidden = true; });

  const active = () => Boolean(url && storage.getAssistantCode());
  const profile = () => storage.getSettings().assistantProfile || {};
  const save = () => storage.saveAssistantChat(turns.slice(-MAX_TURNS).map(({ draft, ...turn }) => turn));
  const visible = () => state.view === "assistant";
  const month = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`; };
  const undoable = (turn) => Boolean(undo) && undo.turn === turn.id && JSON.stringify(undo.read()) === undo.after;
  // Lo que necesitan las tarjetas. También valen los ejercicios archivados: la persona puede volver a pedirlos por su nombre.
  const context = () => ({ catalog: storage.getExerciseCatalog({ includeArchived: true }), session: storage.getActiveSession(), routines: storage.getRoutines(), lastEntry: routines?.lastEntry });

  // Guarda la conversación actual entre las anteriores y deja la pantalla lista para otra.
  function archive() {
    running?.abort();
    running = null;
    const kept = turns.filter((turn) => turn.reply || turn.action).map(({ draft, ...turn }) => (turn.status === "pending" ? { ...turn, status: "stopped" } : turn));
    if (kept.length) storage.saveAssistantHistory([{ id: kept[0].id, turns: kept.slice(-MAX_TURNS) }, ...storage.getAssistantHistory().filter((item) => item.id !== kept[0].id)]);
    turns = [];
    save();
  }

  // La pregunta queda arriba y la respuesta crece hacia abajo, sin que la pantalla se mueva mientras se lee.
  function showLatest(smooth = false) {
    const all = app.querySelectorAll?.(".chat-turn") || [];
    all[all.length - 1]?.scrollIntoView({ block: "start", behavior: smooth && canMove() ? "smooth" : "instant" });
  }

  async function run(turn, connection) {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const reply = visible() && running === connection && app.querySelector(`[data-key="turn-${turn.id}"] .chat-reply`);
      if (reply) reply.innerHTML = replyHtml(turn, context());
    };
    hidden = false;
    const unit = weightUnit(); // la de la pregunta: puede cambiar en Ajustes mientras llega la respuesta
    try {
      const summary = trainingSummary({ sessions: getSessions(), catalog: storage.getExerciseCatalog(), profile: profile(), routines: storage.getRoutines() });
      const { model, cut, usage, action: received } = await request({
        url, code: storage.getAssistantCode(), kind: turn.kind, unit, summary, now: liveText(storage.getActiveSession()).slice(0, 8000), messages: conversationMessages(turns), signal: connection.signal,
        onText: (piece) => { turn.reply += piece; frame ||= requestAnimationFrame(draw); },
        onAction: ({ name, json }) => { turn.draft = { name, unit, input: partialJson(json) || turn.draft?.input || {} }; frame ||= requestAnimationFrame(draw); },
      });
      if (usage) storage.addAssistantUsage(month(), replyCost(model, usage));
      // Lo que no se entiende se dice: nunca se muestra una propuesta a medias como si fuera completa.
      const action = received && { ...received, unit };
      const usable = action && readProposal(action, context().catalog);
      if (action && !usable && !turn.reply.trim()) Object.assign(turn, { status: "error", error: "proposal" });
      else Object.assign(turn, { model, status: cut ? "cut" : "done", ...(usable ? { action } : {}) });
    } catch (error) {
      if (connection.signal.aborted) turn.status = "stopped";
      else Object.assign(turn, { status: "error", error: error?.name === "AssistantError" ? error.code : "unavailable" });
    }
    delete turn.draft;
    if (running !== connection) return undefined; // se empezó otra conversación mientras tanto
    running = null;
    // iOS corta la conexión al cambiar de app: al volver se repite sola, una vez.
    if (hidden && !turn.repeated && ["interrupted", "unavailable"].includes(turn.error) && turn.status === "error") {
      turn.repeated = true;
      return whenVisible(() => { if (!running && turns.at(-1) === turn) retry(); else if (visible()) render(); });
    }
    save();
    if (visible()) render();
    return undefined;
  }

  function whenVisible(action) {
    if (globalThis.document?.visibilityState !== "hidden") return action();
    document.addEventListener("visibilitychange", function back() {
      if (document.visibilityState === "hidden") return;
      document.removeEventListener("visibilitychange", back);
      action();
    });
    return undefined;
  }

  function start(turn) {
    const connection = new AbortController();
    running = connection; // antes de dibujar: el botón de enviar pasa a ser el de detener
    save();
    render();
    showLatest(true);
    return run(turn, connection);
  }

  function submit(question) {
    const text = String(question || "").trim().slice(0, MAX_QUESTION);
    if (!text || running) return undefined;
    // Una pregunta que falló sin respuesta se sustituye por la nueva.
    turns = turns.filter((turn) => turn.reply || turn.action);
    // Durante un entrenamiento, «cámbialo» se refiere al de hoy, no a la rutina de la que se hablaba antes.
    const kind = requestKind(text, storage.getActiveSession() ? "chat" : turns.at(-1)?.kind);
    const turn = { id: `${Date.now()}`, question: text, kind, reply: "", status: "pending" };
    turns.push(turn);
    return start(turn);
  }

  function retry() {
    const turn = turns.at(-1);
    if (!turn || running) return undefined;
    Object.assign(turn, { reply: "", status: "pending", error: undefined, action: undefined });
    return start(turn);
  }

  function clear() {
    running?.abort();
    running = null;
    turns = [];
    save();
  }

  /* ---------- Lo que hacen los botones de las tarjetas ---------- */

  function settle(turn, result) {
    Object.assign(turn.action, result);
    save();
    if (visible()) render();
  }

  function accept(name, turn) {
    const proposal = turn?.action && readProposal(turn.action, context().catalog);
    if (!proposal) return;
    if (name === "save" && proposal.type === "plan") {
      settle(turn, { result: "saved", routineId: routines.save(proposal.plan).id });
      showToast("Rutina guardada");
    }
    if (name === "update" && proposal.type === "plan") {
      const previous = storage.getRoutines().find((routine) => routine.name.toLocaleLowerCase() === proposal.plan.replaces.toLocaleLowerCase());
      const { id } = routines.save(proposal.plan, previous), read = () => routines.find(id);
      if (previous) undo = { turn: turn.id, read, after: JSON.stringify(read()), restore: () => storage.saveRoutine(previous) };
      settle(turn, { result: previous ? "updated" : "saved", routineId: id });
      showToast(previous ? "Rutina actualizada" : "Rutina guardada");
    }
    if (name === "start" && proposal.type === "plan") routines.startOnce(proposal.plan, (sessionId) => settle(turn, { result: "started", sessionId }));
    if (name === "remember" && proposal.type === "profile") {
      storage.saveSettings({ assistantProfile: { ...profile(), ...proposal.profile } });
      settle(turn, { result: "profile" });
      showToast("Perfil actualizado");
    }
    if (name === "apply" && proposal.type === "changes") {
      const before = storage.getActiveSession();
      if (!before) { render(); return; }
      const { catalog, lastEntry } = context();
      const { session, items, changed } = applyChanges(before, proposal.changes, { catalog, lastEntry, create: routines.createExercise, unit: turn.action.unit });
      if (!changed) { render(); return; }
      showSession(session);
      const read = () => storage.getActiveSession();
      undo = { turn: turn.id, read, after: JSON.stringify(read()), restore: () => showSession(before) };
      settle(turn, { result: "applied", items });
      showToast("Cambios aplicados");
    }
    if (name === "undo" && undoable(turn)) {
      undo.restore();
      undo = null;
      settle(turn, { result: "undone" });
      showToast("Cambios deshechos");
    }
  }

  function openCode() {
    const dialog = openSheet({ className: "assistant-sheet", title: active() ? "Cambiar el código de acceso" : "Activar el asistente", body: `<p>El código limita quién puede usarlo. Se guarda solo en este dispositivo y no se incluye en las copias.</p><form class="sheet-form"><label>Código de acceso<input name="code" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></label><p class="weight-error" role="alert"></p><button class="ui-button" type="submit">Activar</button></form><button class="ui-button-plain" data-close>Cancelar</button>` });
    dialog.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = String(new FormData(event.target).get("code") || "").trim();
      const button = dialog.querySelector("[type=submit]"), problem = dialog.querySelector(".weight-error");
      if (!code) return;
      problem.textContent = "";
      Object.assign(button, { disabled: true, textContent: "Comprobando" });
      try {
        await check({ url, code });
        storage.saveAssistantCode(code);
        dialog.close();
        render();
        showToast("Asistente activado");
      } catch (error) {
        problem.textContent = error?.code === "code" ? "Ese código no es válido." : error?.message || ASSISTANT_ERRORS.unavailable;
        Object.assign(button, { disabled: false, textContent: "Activar" });
      }
    });
  }

  function openProfile() {
    const current = profile();
    const option = (value, label, selected) => `<option value="${value}" ${selected ? "selected" : ""}>${label}</option>`;
    const dialog = openSheet({ className: "assistant-sheet", title: "Tu perfil", body: `<form class="sheet-form"><label>Objetivo<select name="goal">${option("", "Sin definir", !current.goal)}${Object.entries(GOALS).map(([id, label]) => option(id, label, current.goal === id)).join("")}</select></label><div class="sheet-pair"><label>Días por semana<select name="days">${option("", "Sin definir", !current.days)}${[1, 2, 3, 4, 5, 6, 7].map((days) => option(days, days, current.days === days)).join("")}</select></label><label>Tiempo por día<select name="minutes">${option("", "Sin definir", !current.minutes)}${[...new Set([30, 45, 60, 75, 90, 120, current.minutes])].filter(Boolean).sort((a, b) => a - b).map((minutes) => option(minutes, `${minutes} min`, current.minutes === minutes)).join("")}</select></label></div><label>Equipo<select name="equipment">${option("", "Sin definir", !current.equipment)}${Object.entries(EQUIPMENT).map(([id, label]) => option(id, label, current.equipment === id)).join("")}</select></label><label>Molestias o límites<input name="notes" type="text" maxlength="${PROFILE_NOTES}" value="${escapeHtml(current.notes || "")}" placeholder="Por ejemplo, hombro derecho" autocomplete="off"></label><button class="ui-button" type="submit">Guardar</button></form><button class="ui-button-plain" data-close>Cancelar</button>` });
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const filled = { goal: data.get("goal"), days: Number(data.get("days")), minutes: Number(data.get("minutes")), equipment: data.get("equipment"), notes: String(data.get("notes") || "").trim() };
      storage.saveSettings({ assistantProfile: Object.fromEntries(Object.entries(filled).filter(([, value]) => value)) });
      dialog.close();
      render();
    });
  }

  function handleClick(event) {
    const question = event.target.closest("[data-assistant-ask]");
    if (question) {
      // Desde otra pantalla (al terminar un entrenamiento, por ejemplo) se abre el chat y se pregunta.
      if (!visible()) enter();
      if (!submit(question.dataset.assistantAsk)) render(); // aún responde a otra pregunta: se muestra esa
      return true;
    }
    const conversation = event.target.closest("[data-conversation]")?.dataset.conversation;
    if (conversation) {
      const history = storage.getAssistantHistory(), chosen = history.find((item) => item.id === conversation);
      if (!chosen) return true;
      archive();
      storage.saveAssistantHistory(storage.getAssistantHistory().filter((item) => item.id !== conversation));
      turns = chosen.turns;
      opened = conversation;
      save(); render(); showLatest();
      return true;
    }
    const button = event.target.closest("[data-action]"), action = button?.dataset.action;
    if (!action?.startsWith("assistant-")) return false;
    if (button.dataset.turn) { accept(action.slice("assistant-".length), turns.find((turn) => turn.id === button.dataset.turn)); return true; }
    if (action === "assistant-stop") running?.abort();
    if (action === "assistant-retry") retry();
    if (action === "assistant-code") openCode();
    if (action === "assistant-profile") openProfile();
    if (action === "assistant-new") { archive(); render(); globalThis.scrollTo?.(0, 0); }
    if (action === "assistant-forget") confirmAction({ title: "¿Borrar las conversaciones?", text: "Las rutinas guardadas y tus entrenamientos no cambian.", action: "Borrar", danger: true }, () => { clear(); storage.saveAssistantHistory([]); render(); showToast("Conversaciones borradas"); });
    if (action === "assistant-off") confirmAction({ title: "¿Desactivar el asistente?", text: "Se borran el código de acceso y las conversaciones de este dispositivo. Tus rutinas y entrenamientos no cambian.", action: "Desactivar", danger: true }, () => { clear(); storage.clearAssistant(); render(); });
    return true;
  }

  // Al entrar en la pantalla. Una conversación de otro día se guarda y se empieza de cero: así no arrastra datos viejos ni su coste.
  let opened = null; // conversación antigua abierta a propósito
  function enter() {
    if (!visible() && (state.view !== "routine" || state.routineFrom !== "assistant")) state.assistantFrom = state.view;
    state.view = "assistant";
    const last = turns.at(-1);
    if (last && !running && turns[0].id !== opened && Date.now() - Number(last.id) > FRESH) archive();
  }

  function handleSubmit(event) {
    if (event.target.id !== "assistant-form") return false;
    event.preventDefault();
    const field = event.target.elements.question;
    if (running || !field.value.trim()) return true;
    const question = field.value;
    typed = "";
    field.value = "";
    field.style.height = "";
    // En el teléfono se cierra el teclado para dejar sitio a la respuesta.
    if (globalThis.matchMedia?.("(pointer: coarse)").matches) field.blur();
    submit(question);
    return true;
  }

  return {
    active, handleClick, handleSubmit, showLatest, enter,
    // Abre el chat con una frase empezada para que la persona la termine.
    open(text = "") {
      typed = text;
      enter();
      render();
      const field = app.querySelector("#assistant-question");
      if (field && text) { field.focus(); field.setSelectionRange?.(field.value.length, field.value.length); }
    },
    // Intro envía; Mayús + Intro añade una línea.
    handleKey(event) {
      if (event.target.id !== "assistant-question" || event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      event.target.form.requestSubmit();
    },
    handleInput(event) {
      if (event.target.id !== "assistant-question") return false;
      const field = event.target;
      typed = field.value;
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`; // el borde no entra en scrollHeight
      return true;
    },
    // Tras «Borrar todos los datos», la conversación en memoria tampoco se conserva.
    reset: clear,
    // UI-05: sin argumentos es una pestaña y la barra sigue visible bajo el campo; con ellos, una pantalla con volver.
    screen(backView = "", backLabel = "") {
      const fresh = turns.length ? `<button class="ui-back chat-new" data-action="assistant-new" aria-label="Nueva conversación">Nueva</button>` : "";
      const nav = backView ? `<nav class="ui-nav chat-nav"><button class="ui-back" data-view="${backView}">${icon("left")}<span>${escapeHtml(backLabel)}</span></button>${fresh}</nav>`
        : turns.length ? `<header class="ui-nav chat-nav"><h1>Asistente</h1>${fresh}</header>` : "";
      const shared = turns.length && context();
      const content = turns.length ? `${backView ? `<h1 class="visually-hidden">Asistente</h1>` : ""}${turns.map((turn, index) => turnHtml(turn, index === turns.length - 1, { ...shared, canUndo: undoable(turn) })).join("")}` : emptyHtml(suggestedQuestions(getSessions(), { active: storage.getActiveSession(), routines: storage.getRoutines() }), profile(), storage.getAssistantHistory());
      const button = running
        ? `<button class="chat-send" type="button" data-key="stop" data-action="assistant-stop" aria-label="Detener la respuesta">${icon("stop")}</button>`
        : `<button class="chat-send" type="submit" data-key="send" aria-label="Enviar pregunta">${icon("send")}</button>`;
      return `<section class="screen ui-screen chat-screen${backView ? "" : " chat-tab"}">${nav}${content}</section><form id="assistant-form" class="ui-dock chat-composer"><label class="visually-hidden" for="assistant-question">Pregunta para el asistente</label><textarea id="assistant-question" name="question" rows="1" maxlength="${MAX_QUESTION}" placeholder="Pregunta algo" enterkeyhint="send" autocomplete="off" data-keep>${escapeHtml(typed)}</textarea>${button}</form>`;
    },
    settings() {
      if (!url) return "";
      const footer = `<p class="ui-group-footer">Responde con Claude a preguntas sobre tus entrenamientos y prepara rutinas. Solo cuando preguntas, envía un resumen de ellos por internet.</p>`;
      if (!active()) return `<h2 class="ui-group-header">Asistente</h2><div class="ui-group"><button class="ui-row" data-action="assistant-code"><span class="ui-row-icon">${icon("chat", true)}</span><span class="ui-row-main"><strong>Activar asistente</strong><small>Necesita un código de acceso</small></span>${chevron()}</button></div>${footer}`;
      const { questions, usd } = storage.getAssistantUsage(month());
      const spent = usd > 0 && usd < 0.01 ? "menos de 0,01 USD" : `unos ${formatTotal(usd)} USD`;
      const forget = turns.length || storage.getAssistantHistory().length ? `<button class="ui-row ui-row-danger" data-action="assistant-forget"><span class="ui-row-icon">${icon("trash")}</span><span class="ui-row-main">Borrar conversaciones</span></button>` : "";
      return `<h2 class="ui-group-header">Asistente</h2><div class="ui-group">${profileRow(profile())}<div class="ui-row"><span class="ui-row-icon">${icon("usage")}</span><span class="ui-row-main"><strong>Este mes</strong><small>${questions ? `${formatTotal(questions)} ${questions === 1 ? "pregunta" : "preguntas"} · ${spent}` : "Sin preguntas todavía"}</small></span></div><button class="ui-row" data-action="assistant-code"><span class="ui-row-icon">${icon("key")}</span><span class="ui-row-main"><strong>Cambiar código de acceso</strong></span>${chevron()}</button>${forget}<button class="ui-row ui-row-danger" data-action="assistant-off"><span class="ui-row-icon">${icon("off")}</span><span class="ui-row-main">Desactivar asistente</span></button></div><p class="ui-group-footer">Responde con Claude y solo envía un resumen de tus entrenamientos cuando preguntas. El gasto es una estimación de este dispositivo; el real está en la consola de Claude.</p>`;
    },
  };
}
