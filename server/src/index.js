// IA-01: servidor del asistente (Cloudflare Worker). Guarda la clave de Claude, comprueba el código de acceso y
// pasa la respuesta a la app tal como llega. No guarda preguntas ni entrenamientos, y no los escribe en registros.
import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, SYSTEM_PROMPT_KG, TEXT_PROMPT } from "./prompt.js";
import { TOOLS, TOOLS_KG } from "./tools.js";

// La app solo dice qué tipo de pregunta es; el modelo y sus límites se deciden aquí.
export const MODELS = Object.freeze({
  chat: { model: "claude-haiku-5-5", max_tokens: 8000, output_config: { effort: "medium" } },
  // Si los filtros de seguridad rechazan una rutina por error, la API la reintenta sola con otro Sonnet. Haiku no tiene esa opción.
  routine: { model: "claude-sonnet-5-6", max_tokens: 16000, output_config: { effort: "medium" }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" },
});

// Límites de lo que se puede enviar en una pregunta: acotan su coste y la mantienen en la tarifa baja de Haiku (100.000 tokens).
export const LIMITS = Object.freeze({ body: 400_000, summary: 60_000, messages: 40, text: 80_000, now: 8_000, result: 300 });
const MIN_CODE = 16;

const json = (status, code, headers) => new Response(JSON.stringify({ error: code }), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Solo la app publicada (y el servidor local, si se configura) puede leer las respuestas desde un navegador.
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "86400", Vary: "Origin" };
}

// Compara resúmenes de longitud fija para que el tiempo de respuesta no dé pistas sobre el código.
async function sameText(a, b) {
  const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0) === 0;
}

async function authorized(request, env) {
  const [, code] = /^Bearer (.+)$/.exec(request.headers.get("Authorization") || "") || [];
  return Boolean(code) && sameText(code, env.ACCESS_CODE);
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && Boolean(value.trim());
// Una propuesta anterior viaja con su resultado (guardada, aplicada o sin responder) para que el modelo sepa qué pasó con ella.
const validAction = (action) => isRecord(action) && TOOLS.some((tool) => tool.name === action.name) && isRecord(action.input) && hasText(action.result) && action.result.length <= LIMITS.result;

// Devuelve los mensajes listos para la API, o null si la petición no tiene la forma esperada.
export function buildMessages({ summary, messages, now, actions } = {}) {
  if (typeof summary !== "string" || !summary.trim() || summary.length > LIMITS.summary) return null;
  if (!Array.isArray(messages) || !messages.length || messages.length > LIMITS.messages || messages.length % 2 === 0) return null;
  // Preguntas y respuestas alternas, empezando y terminando con la persona.
  const valid = (message, index) => {
    if (message?.role !== (index % 2 ? "assistant" : "user") || typeof message.content !== "string") return false;
    if (message.action === undefined) return Boolean(message.content.trim());
    return actions === true && message.role === "assistant" && validAction(message.action);
  };
  if (!messages.every(valid)) return null;
  if (now !== undefined && (typeof now !== "string" || now.length > LIMITS.now)) return null;
  if (messages.reduce((total, message) => total + message.content.length + (message.action ? JSON.stringify(message.action.input).length : 0), 0) > LIMITS.text) return null;
  const cache = { cache_control: { type: "ephemeral" } };
  // El entrenamiento en curso cambia con cada serie: va en la última pregunta, y entonces no compensa guardarla en la caché.
  const live = hasText(now);
  return messages.map(({ role, content, action }, index) => ({
    role,
    content: [
      ...(messages[index - 1]?.action ? [{ type: "tool_result", tool_use_id: `propuesta_${index - 1}`, content: messages[index - 1].action.result }] : []),
      // El resumen se repite igual en toda la conversación: a partir de la segunda pregunta se cobra al 10 % en Haiku y al 5 % en Sonnet.
      ...(index === 0 ? [{ type: "text", text: `<entrenamientos>\n${summary}\n</entrenamientos>`, ...cache }] : []),
      ...(live && index === messages.length - 1 ? [{ type: "text", text: `<ahora>\n${now}\n</ahora>` }] : []),
      ...(content.trim() ? [{ type: "text", text: content, ...(!live && index > 0 && index === messages.length - 1 ? cache : {}) }] : []),
      ...(action ? [{ type: "tool_use", id: `propuesta_${index}`, name: action.name, input: action.input }] : []),
    ],
  }));
}

// Traduce los fallos de la API a un código que la app sabe explicar. El detalle técnico queda en el registro, sin datos de la persona.
function apiFailure(error) {
  if (error instanceof Anthropic.APIError) console.error("Claude API", error.status, error.type, error.errorCode, error.requestID);
  else console.error("Claude API", error?.name);
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError || error?.status === 402) return [402, "budget"];
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return [500, "setup"];
  if (error instanceof Anthropic.RateLimitError || error?.type === "overloaded_error") return [503, "busy"];
  // Las consultas se validan antes de enviarlas: un 400 suele ser saldo agotado o un cambio en la API.
  if (error instanceof Anthropic.BadRequestError) return [502, "rejected"];
  return [502, "unavailable"];
}

export async function handle(request, env, { fetch: apiFetch } = {}) {
  const cors = corsHeaders(request, env);
  if (!cors) return json(403, "origin");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!env.ANTHROPIC_API_KEY || String(env.ACCESS_CODE || "").length < MIN_CODE) return json(500, "setup", cors);
  if (!(await authorized(request, env))) return json(401, "code", cors);
  // GET sirve para comprobar el código desde Ajustes: no llama a Claude ni gasta saldo.
  if (request.method === "GET") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json(405, "method", cors);

  const body = await request.text();
  if (body.length > LIMITS.body) return json(413, "too_long", cors);
  let input;
  try { input = JSON.parse(body); } catch { return json(400, "format", cors); }
  const options = Object.hasOwn(MODELS, input?.kind) ? MODELS[input.kind] : null;
  const messages = options && buildMessages(input);
  if (!messages) return json(400, "format", cors);

  // Las apps anteriores a 1.15.0 no saben mostrar propuestas: reciben las instrucciones de siempre, sin herramientas.
  // Desde 1.19.0 la app dice si la persona usa kilogramos; el resumen ya llega en esa unidad y la propuesta debe volver en ella.
  const kilos = input.unit === "kg";
  const abilities = input.actions === true
    ? { system: kilos ? SYSTEM_PROMPT_KG : SYSTEM_PROMPT, tools: kilos ? TOOLS_KG : TOOLS, tool_choice: { type: "auto", disable_parallel_tool_use: true } }
    : { system: TEXT_PROMPT };

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}), ...(apiFetch ? { fetch: apiFetch } : {}), maxRetries: 1 });
  try {
    // La respuesta pasa sin procesarse: el Worker casi no usa CPU y, si la persona la detiene, se corta también en Claude.
    const upstream = await client.beta.messages.create({ ...options, ...abilities, messages, stream: true }).asResponse();
    return new Response(upstream.body, { headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform" } });
  } catch (error) {
    const [status, code] = apiFailure(error);
    return json(status, code, cors);
  }
}

export default { fetch: (request, env) => handle(request, env) };
