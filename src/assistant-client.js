// IA-01: conexión con el servidor del asistente (carpeta server/). Nada de esto se ejecuta hasta que la persona pregunta.
import { searchText } from "./data.js";

// Dirección del servidor publicado (Cloudflare). Vacía, el asistente no aparecería en ninguna parte de la app publicada.
const PUBLISHED_URL = "https://sterk-assistant.sterk-assistant.workers.dev";
const LOCAL_URL = "http://127.0.0.1:8084";
export const assistantUrl = (host = globalThis.location?.hostname) => (["127.0.0.1", "localhost"].includes(host) ? LOCAL_URL : PUBLISHED_URL);

const HISTORY = 8;       // conversaciones largas: solo se reenvían las últimas preguntas con su respuesta,
const HISTORY_TEXT = 50_000; // y menos si son muy largas (el servidor rechaza más de 80.000 caracteres)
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
  proposal: "La propuesta llegó incompleta. No ha cambiado nada en Sterk.",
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

// USD por millón de tokens (precios del 2026-12-23): entrada, escritura en caché, lectura de caché y salida.
const PRICES = Object.freeze({ haiku: [0.1, 0.125, 0.01, 0.5], sonnet: [2, 2.5, 0.1, 10] });
export function replyCost(model, usage = {}) {
  const [input, write, read, output] = PRICES[/haiku/.test(model) ? "haiku" : "sonnet"];
  return ((usage.input_tokens || 0) * input + (usage.cache_creation_input_tokens || 0) * write + (usage.cache_read_input_tokens || 0) * read + (usage.output_tokens || 0) * output) / 1e6;
}

// Sonnet cuesta unas veinte veces más que Haiku: se reserva para crear o cambiar rutinas. Lo demás, también un entrenamiento suelto
// o los cambios en el que está en curso, lo responde Haiku.
const PLAN = /\b(rutinas?|plan(es)?|programa|split|mesociclo|semana de entreno|semana de entrenamiento)\b/;
const MAKE = /\b(cre(a|as|ar|ame|es)|haz(me)?|hacer(me)?|arm(a|ar|ame|es)|disen(a|ar|ame|es)|gener(a|ar|ame)|prepar(a|ar|ame)|propon(me|er)?|dame|quiero|necesito|organiz(a|ar|ame)|planific(a|ar|ame)|sugier(e|eme)|recomiend(a|ame))\b/;
const REFINE = /\b(mas|menos|sin|con|mejor|otr[oa]s?|solo|dias?)\b/, ASKS = /[?¿]|^(que|como|cual|cuando|cuant|por que|para que|quien|donde)/;
const CHANGE = /\b(cambi|convi(?=ert)|quit|anad|agreg|reempla|sustitu|ajust|modific|adapt|reduc|acort|alarg|pasal|hazl|ponl|ponme)[a-z]*\b/;
export function requestKind(question, previousKind = "chat") {
  const text = searchText(question);
  // Una rutina pegada («Press banca 4x8…») también es trabajo para Sonnet, aunque no lo pida con palabras.
  if ((PLAN.test(text) && (MAKE.test(text) || CHANGE.test(text))) || (text.match(/\d+\s*(x|×|series)\s*(de\s*)?\d*/g) || []).length > 5) return "routine";
  // Tras una rutina, «más corta» o «sin peso muerto» también piden cambiarla; una duda sobre ella, no.
  return previousKind === "routine" && (CHANGE.test(text) || (REFINE.test(text) && !ASKS.test(text.trim()))) ? "routine" : "chat";
}

// Qué pasó con cada propuesta: el modelo lo necesita para saber si cambiarla o partir de ella.
const RESULTS = Object.freeze({
  saved: "La persona la guardó en sus rutinas.",
  updated: "La persona actualizó su rutina guardada con ella.",
  started: "La persona empezó ese entrenamiento.",
  applied: "La persona aplicó los cambios.",
  undone: "La persona aplicó los cambios y después los deshizo.",
  profile: "La persona lo guardó en su perfil.",
});
const PENDING = "Mostrada en pantalla. La persona todavía no la ha aceptado.";

// Solo viajan las preguntas que obtuvieron respuesta, y al final la que se está haciendo.
export function conversationMessages(turns) {
  const current = turns.at(-1);
  let size = 0;
  const answered = turns.slice(0, -1).filter((turn) => turn.reply.trim() || turn.action).slice(-HISTORY).reverse()
    .filter((turn) => { size += turn.question.length + turn.reply.length + JSON.stringify(turn.action?.input || "").length; return size <= HISTORY_TEXT; }).reverse();
  const reply = ({ reply: content, action }) => ({ role: "assistant", content, ...(action ? { action: { name: action.name, input: action.input, result: RESULTS[action.result] || PENDING } } : {}) });
  return [...answered.flatMap((turn) => [{ role: "user", content: turn.question }, reply(turn)]), { role: "user", content: current.question }];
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

// Envía la conversación y entrega el texto a medida que llega; una propuesta se entrega como { name, json } mientras se escribe.
// Devuelve el modelo que respondió, si la respuesta quedó cortada, la propuesta completa y los tokens usados.
export async function askAssistant({ url, code, kind, unit = "lb", summary, now = "", messages, signal, onText, onAction = () => {}, fetch: fetchImpl = globalThis.fetch.bind(globalThis), silence = SILENCE }) {
  const connection = new AbortController();
  const stop = () => connection.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop, { once: true });
  let timer;
  const listen = () => { clearTimeout(timer); timer = setTimeout(stop, silence); };
  let model = "", ending = "", text = "", action = null;
  const usage = {};
  // Los contadores llegan dos veces y algunos, vacíos la segunda: cuenta el último valor de cada uno.
  const count = (values = {}) => Object.entries(values || {}).forEach(([key, value]) => { if (Number.isFinite(value)) usage[key] = value; });
  const read = eventReader((event) => {
    if (event.type === "message_start") { model = event.message.model; count(event.message.usage); }
    else if (event.type === "content_block_start" && event.content_block?.type === "tool_use") { action = { index: event.index, name: event.content_block.name, json: "" }; onAction(action); }
    else if (event.type === "content_block_delta" && event.delta.type === "text_delta") { text += event.delta.text; onText(event.delta.text); }
    else if (event.type === "content_block_delta" && event.delta.type === "input_json_delta" && event.index === action?.index) { action.json += event.delta.partial_json; onAction(action); }
    else if (event.type === "message_delta") { ending = event.delta.stop_reason || ending; count(event.usage); }
    else if (event.type === "error") throw new AssistantError(event.error?.type === "overloaded_error" ? "busy" : "interrupted");
  });
  try {
    listen();
    const response = await send(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${code}` }, body: JSON.stringify({ kind, actions: true, ...(unit === "lb" ? {} : { unit }), summary, ...(now ? { now } : {}), messages }), signal: connection.signal }, fetchImpl);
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
    throw new AssistantError(text || action ? "interrupted" : "unavailable");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
  if (ending === "refusal") throw new AssistantError("refused");
  if (!ending) throw new AssistantError("interrupted");
  // Una propuesta solo cuenta si llegó entera: a medias podría parecer una rutina completa y no serlo.
  let input = null;
  if (action && ending === "tool_use") try { input = JSON.parse(action.json); } catch { /* se avisa abajo */ }
  if (action && (input === null || typeof input !== "object" || Array.isArray(input))) throw new AssistantError("proposal");
  if (!text.trim() && !action) throw new AssistantError("unavailable");
  return { model, cut: ending === "max_tokens", usage, action: action && { name: action.name, input } };
}
