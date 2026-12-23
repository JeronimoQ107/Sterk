// IA-01: pantalla del asistente, su sección de Ajustes y la conversación. Lee los entrenamientos, nunca los modifica.
import { ASSISTANT_ERRORS, askAssistant, assistantUrl, checkCode, conversationMessages, requestKind } from "./assistant-client.js";
import { escapeHtml } from "./format.js";
import { icon } from "./icons.js";
import { canMove } from "./motion.js";
import { ask as confirmAction, showSheet } from "./sheet.js";
import { GOALS, suggestedQuestions, trainingSummary } from "./training-summary.js";

const MAX_QUESTION = 1000;
const MAX_TURNS = 20; // conversación que se conserva en el teléfono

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
  const parts = [GOALS[profile.goal], profile.days && `${profile.days} ${profile.days === 1 ? "día" : "días"} por semana`, profile.notes].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Objetivo, días y molestias";
}

function turnHtml(turn, last) {
  const waiting = turn.status === "pending" && !turn.reply;
  const failed = turn.status === "error";
  const note = failed ? ASSISTANT_ERRORS[turn.error] || ASSISTANT_ERRORS.unavailable
    : turn.status === "stopped" ? "Respuesta detenida."
    : turn.status === "cut" ? "La respuesta se cortó por ser muy larga." : "";
  const author = turn.status === "done" && modelName(turn.model);
  return `<article class="chat-turn" data-key="turn-${escapeHtml(turn.id)}"><p class="chat-question">${escapeHtml(turn.question)}</p><div class="chat-reply" aria-busy="${turn.status === "pending"}">${waiting ? `<p class="chat-waiting">${turn.kind === "routine" ? "Preparando la rutina" : "Pensando"}<i></i><i></i><i></i></p>` : renderReply(turn.reply)}</div>${note ? `<p class="chat-note${failed ? " chat-failed" : ""}" role="status">${escapeHtml(note)}</p>` : ""}${last && (failed || turn.status === "stopped") ? `<button class="ui-pill" data-action="assistant-retry">Reintentar</button>` : ""}${author ? `<p class="chat-note">Respondió ${author}</p>` : ""}</article>`;
}

function emptyHtml(questions, profile) {
  return `<header class="ui-title"><h1>Asistente</h1><p>Pregunta por tus entrenamientos, tus récords o qué hacer hoy.</p></header>
    <h2 class="ui-group-header">Prueba con</h2>
    <div class="ui-group">${questions.map((question) => `<button class="ui-row ui-row-link" data-assistant-ask="${escapeHtml(question)}"><span class="ui-row-main">${escapeHtml(question)}</span></button>`).join("")}</div>
    <h2 class="ui-group-header">Para afinar las respuestas</h2>
    <div class="ui-group">${profileRow(profile)}</div>
    <p class="ui-group-footer">Al preguntar, Sterk envía a Claude un resumen de tus entrenamientos y este perfil. Puede equivocarse: ante un dolor o una lesión, consulta a un profesional.</p>`;
}
const profileRow = (profile) => `<button class="ui-row" data-action="assistant-profile"><span class="ui-row-icon">${icon("user")}</span><span class="ui-row-main"><strong>Tu perfil</strong><small>${escapeHtml(profileLabel(profile))}</small></span>${chevron()}</button>`;

/* ---------- Controlador ---------- */

export function createAssistant({ app, storage, state, render, showToast, getSessions, url = assistantUrl(), request = askAssistant, check = checkCode }) {
  // Una respuesta que estaba llegando cuando iOS cerró la app ya no va a terminar.
  let turns = storage.getAssistantChat().map((turn) => (turn.status === "pending" ? { ...turn, status: "error", error: "interrupted" } : turn));
  let running = null;

  const active = () => Boolean(url && storage.getAssistantCode());
  const profile = () => storage.getSettings().assistantProfile || {};
  const save = () => storage.saveAssistantChat(turns.slice(-MAX_TURNS));
  const visible = () => state.view === "assistant";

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
      if (reply) reply.innerHTML = renderReply(turn.reply);
    };
    try {
      const summary = trainingSummary({ sessions: getSessions(), catalog: storage.getExerciseCatalog(), profile: profile(), active: storage.getActiveSession() });
      const { model, cut } = await request({
        url, code: storage.getAssistantCode(), kind: turn.kind, summary, messages: conversationMessages(turns), signal: connection.signal,
        onText: (piece) => { turn.reply += piece; frame ||= requestAnimationFrame(draw); },
      });
      Object.assign(turn, { model, status: cut ? "cut" : "done" });
    } catch (error) {
      if (connection.signal.aborted) turn.status = "stopped";
      else Object.assign(turn, { status: "error", error: error?.name === "AssistantError" ? error.code : "unavailable" });
    }
    if (running !== connection) return; // se empezó otra conversación mientras tanto
    running = null;
    save();
    if (visible()) render();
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
    turns = turns.filter((turn) => turn.reply);
    const turn = { id: `${Date.now()}`, question: text, kind: requestKind(text, turns.at(-1)?.kind), reply: "", status: "pending" };
    turns.push(turn);
    return start(turn);
  }

  function retry() {
    const turn = turns.at(-1);
    if (!turn || running) return undefined;
    Object.assign(turn, { reply: "", status: "pending", error: undefined });
    return start(turn);
  }

  function clear() {
    running?.abort();
    running = null;
    turns = [];
    save();
  }

  function openSheet({ className, title, body }) {
    const dialog = document.createElement("dialog");
    dialog.className = className;
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<h2 tabindex="-1" autofocus>${title}</h2>${body}`;
    dialog.addEventListener("click", (event) => { if (event.target.closest("[data-close]")) dialog.close(); });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    showSheet(dialog);
    return dialog;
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
    const dialog = openSheet({ className: "assistant-sheet", title: "Tu perfil", body: `<form class="sheet-form"><label>Objetivo<select name="goal">${option("", "Sin definir", !current.goal)}${Object.entries(GOALS).map(([id, label]) => option(id, label, current.goal === id)).join("")}</select></label><label>Días por semana<select name="days">${option("", "Sin definir", !current.days)}${[1, 2, 3, 4, 5, 6, 7].map((days) => option(days, days, current.days === days)).join("")}</select></label><label>Molestias o límites<input name="notes" type="text" maxlength="200" value="${escapeHtml(current.notes || "")}" placeholder="Por ejemplo, hombro derecho" autocomplete="off"></label><button class="ui-button" type="submit">Guardar</button></form><button class="ui-button-plain" data-close>Cancelar</button>` });
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.target);
      const days = Number(data.get("days"));
      const notes = String(data.get("notes") || "").trim();
      storage.saveSettings({ assistantProfile: { ...(data.get("goal") ? { goal: data.get("goal") } : {}), ...(days ? { days } : {}), ...(notes ? { notes } : {}) } });
      dialog.close();
      render();
    });
  }

  function handleClick(event) {
    const question = event.target.closest("[data-assistant-ask]");
    if (question) { submit(question.dataset.assistantAsk); return true; }
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action?.startsWith("assistant-")) return false;
    if (action === "assistant-stop") running?.abort();
    if (action === "assistant-retry") retry();
    if (action === "assistant-code") openCode();
    if (action === "assistant-profile") openProfile();
    if (action === "assistant-new") { clear(); render(); globalThis.scrollTo?.(0, 0); }
    if (action === "assistant-off") confirmAction({ title: "¿Desactivar el asistente?", text: "Se borran el código de acceso y la conversación de este dispositivo. Tus entrenamientos no cambian.", action: "Desactivar", danger: true }, () => { clear(); storage.saveAssistantCode(""); render(); });
    return true;
  }

  function handleSubmit(event) {
    if (event.target.id !== "assistant-form") return false;
    event.preventDefault();
    const field = event.target.elements.question;
    if (running || !field.value.trim()) return true;
    const question = field.value;
    field.value = "";
    field.style.height = "";
    // En el teléfono se cierra el teclado para dejar sitio a la respuesta.
    if (globalThis.matchMedia?.("(pointer: coarse)").matches) field.blur();
    submit(question);
    return true;
  }

  return {
    active, handleClick, handleSubmit, showLatest,
    // Intro envía; Mayús + Intro añade una línea.
    handleKey(event) {
      if (event.target.id !== "assistant-question" || event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      event.target.form.requestSubmit();
    },
    handleInput(event) {
      if (event.target.id !== "assistant-question") return false;
      const field = event.target;
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`; // el borde no entra en scrollHeight
      return true;
    },
    // Tras «Borrar todos los datos», la conversación en memoria tampoco se conserva.
    reset: clear,
    screen(backView, backLabel) {
      const nav = `<nav class="ui-nav chat-nav"><button class="ui-back" data-view="${backView}">${icon("left")}<span>${escapeHtml(backLabel)}</span></button>${turns.length ? `<button class="ui-back chat-new" data-action="assistant-new" aria-label="Nueva conversación">Nueva</button>` : ""}</nav>`;
      const content = turns.length ? `<h1 class="visually-hidden">Asistente</h1>${turns.map((turn, index) => turnHtml(turn, index === turns.length - 1)).join("")}` : emptyHtml(suggestedQuestions(getSessions()), profile());
      const button = running
        ? `<button class="chat-send" type="button" data-key="stop" data-action="assistant-stop" aria-label="Detener la respuesta">${icon("stop")}</button>`
        : `<button class="chat-send" type="submit" data-key="send" aria-label="Enviar pregunta">${icon("send")}</button>`;
      return `<section class="screen ui-screen chat-screen">${nav}${content}</section><form id="assistant-form" class="ui-dock chat-composer"><label class="visually-hidden" for="assistant-question">Pregunta para el asistente</label><textarea id="assistant-question" name="question" rows="1" maxlength="${MAX_QUESTION}" placeholder="Pregunta algo" enterkeyhint="send" autocomplete="off" data-keep></textarea>${button}</form>`;
    },
    settings() {
      if (!url) return "";
      const footer = `<p class="ui-group-footer">Responde con Claude a preguntas sobre tus entrenamientos. Solo cuando preguntas, envía un resumen de ellos por internet.</p>`;
      if (!active()) return `<h2 class="ui-group-header">Asistente</h2><div class="ui-group"><button class="ui-row" data-action="assistant-code"><span class="ui-row-icon">${icon("chat")}</span><span class="ui-row-main"><strong>Activar asistente</strong><small>Necesita un código de acceso</small></span>${chevron()}</button></div>${footer}`;
      return `<h2 class="ui-group-header">Asistente</h2><div class="ui-group">${profileRow(profile())}<button class="ui-row" data-action="assistant-code"><span class="ui-row-icon">${icon("key")}</span><span class="ui-row-main"><strong>Cambiar código de acceso</strong></span>${chevron()}</button><button class="ui-row ui-row-danger" data-action="assistant-off"><span class="ui-row-icon">${icon("close")}</span><span class="ui-row-main">Desactivar asistente</span></button></div>${footer}`;
    },
  };
}
