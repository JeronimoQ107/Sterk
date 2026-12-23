// IA-01: conexión con el servidor del asistente (carpeta server/). Nada de esto se ejecuta hasta que la persona pregunta.
import { searchText } from "./data.js";

// Dirección del servidor publicado (Cloudflare). Vacía, el asistente no aparecería en ninguna parte de la app publicada.
const PUBLISHED_URL = "https://sterk-assistant.sterk-assistant.workers.dev";
const LOCAL_URL = "http://127.0.0.1:8084";
export const assistantUrl = (host = globalThis.location?.hostname) => (["127.0.0.1", "localhost"].includes(host) ? LOCAL_URL : PUBLISHED_URL);

const HISTORY = 8;       // conversaciones largas: solo se reenvían las últimas preguntas con su respuesta
const SILENCE = 60_000;  // sin recibir nada en este tiempo, la conexión se da por perdida

export const ASSISTANT_ERRORS = Object.freeze({
  offline: "Sin conexión. El asistente necesita internet; el resto de Sterk funciona igual.",
  code: "El código de acceso no es válido. Cámbialo en Ajustes.",
  budget: "Se agotó el saldo de Claude o el límite de gasto del mes.",
  busy: "Claude está saturado en este momento. Reinténtalo en un minuto.",
  refused: "Claude no puede responder a esa pregunta. Prueba a plantearla de otra forma.",
  rejected: "Claude rechazó la consulta. Comprueba si queda saldo en su consola.",
  too_long: "La conversación es demasiado larga. Empieza una nueva.",
  setup: "El servidor del asistente no está bien configurado.",
  interrupted: "La respuesta se interrumpió antes de terminar.",
  unavailable: "El asistente no respondió.",
});

export class AssistantError extends Error {
  constructor(code) {
    const known = Object.hasOwn(ASSISTANT_ERRORS, code) ? code : "unavailable";
    super(ASSISTANT_ERRORS[known]);
    this.name = "AssistantError";
    this.code = known;
  }
}

// Sonnet cuesta unas veinte veces más que Haiku: se reserva para crear o cambiar rutinas. Lo demás lo responde Haiku.
const PLAN = /\b(rutinas?|plan(es)?|programa|split|mesociclo|semana de entreno|semana de entrenamiento)\b/;
const MAKE = /\b(cre(a|as|ar|ame|es)|haz(me)?|hacer(me)?|arm(a|ar|ame|es)|disen(a|ar|ame|es)|gener(a|ar|ame)|prepar(a|ar|ame)|propon(me|er)?|dame|quiero|necesito|organiz(a|ar|ame)|planific(a|ar|ame)|sugier(e|eme)|recomiend(a|ame))\b/;
const CHANGE = /\b(cambi|quit|anad|agreg|reempla|sustitu|ajust|modific|adapt|reduc|acort|alarg|pasal|hazl|ponl|ponme)[a-z]*\b/;
export function requestKind(question, previousKind = "chat") {
  const text = searchText(question);
  if (PLAN.test(text) && (MAKE.test(text) || CHANGE.test(text))) return "routine";
  return previousKind === "routine" && CHANGE.test(text) ? "routine" : "chat";
}

// Solo viajan las preguntas que obtuvieron respuesta, y al final la que se está haciendo.
export function conversationMessages(turns) {
  const current = turns.at(-1);
  const answered = turns.slice(0, -1).filter((turn) => turn.reply.trim()).slice(-HISTORY);
  return [...answered.flatMap((turn) => [{ role: "user", content: turn.question }, { role: "assistant", content: turn.reply }]), { role: "user", content: current.question }];
}

async function send(url, options, fetchImpl) {
  let response;
  try { response = await fetchImpl(url, { ...options, cache: "no-store", credentials: "omit" }); }
  catch (error) {
    if (options.signal?.aborted) throw error;
    throw new AssistantError(globalThis.navigator?.onLine === false ? "offline" : "unavailable");
  }
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({}));
  throw new AssistantError(error);
}

// Comprueba el código sin preguntar nada a Claude: no gasta saldo.
export async function checkCode({ url, code, fetch: fetchImpl = globalThis.fetch.bind(globalThis) }) {
  await send(url, { headers: { Authorization: `Bearer ${code}` } }, fetchImpl);
}

// Eventos SSE: bloques separados por una línea vacía. Un trozo de red puede cortar un bloque o una letra con tilde por la mitad.
export function eventReader(onEvent) {
  const decoder = new TextDecoder();
  let buffer = "";
  return (chunk) => {
    buffer += decoder.decode(chunk, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop();
    for (const block of blocks) {
      const data = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
      if (data) onEvent(JSON.parse(data));
    }
  };
}

// Envía la conversación y entrega el texto a medida que llega. Devuelve el modelo que respondió y si la respuesta quedó cortada.
export async function askAssistant({ url, code, kind, summary, messages, signal, onText, fetch: fetchImpl = globalThis.fetch.bind(globalThis), silence = SILENCE }) {
  const connection = new AbortController();
  const stop = () => connection.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop, { once: true });
  let timer;
  const listen = () => { clearTimeout(timer); timer = setTimeout(stop, silence); };
  let model = "", ending = "", text = "";
  const read = eventReader((event) => {
    if (event.type === "message_start") model = event.message.model;
    else if (event.type === "content_block_delta" && event.delta.type === "text_delta") { text += event.delta.text; onText(event.delta.text); }
    else if (event.type === "message_delta") ending = event.delta.stop_reason || ending;
    else if (event.type === "error") throw new AssistantError(event.error?.type === "overloaded_error" ? "busy" : "interrupted");
  });
  try {
    listen();
    const response = await send(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${code}` }, body: JSON.stringify({ kind, summary, messages }), signal: connection.signal }, fetchImpl);
    const reader = response.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      listen();
      read(value);
    }
  } catch (error) {
    stop();
    if (error instanceof AssistantError || signal?.aborted) throw error;
    throw new AssistantError(text ? "interrupted" : "unavailable");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
  if (ending === "refusal") throw new AssistantError("refused");
  if (!ending) throw new AssistantError("interrupted");
  if (!text.trim()) throw new AssistantError("unavailable");
  return { model, cut: ending === "max_tokens" };
}
