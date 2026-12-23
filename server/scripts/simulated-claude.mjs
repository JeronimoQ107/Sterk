// Imitación de POST /v1/messages con los mismos eventos SSE. Los textos son fijos y se anuncian como simulados.
// Palabras en la pregunta que provocan un caso: «sin saldo», «saturado», «sin clave», «rechaza», «cortada», «se cae».
const FAILURES = [
  [/sin saldo/i, 402, { type: "billing_error", message: "Simulado" }],
  [/saturado/i, 529, { type: "overloaded_error", message: "Simulado" }],
  [/sin clave/i, 401, { type: "authentication_error", message: "Simulado" }],
];

const CHAT = (stalled) => `Respuesta simulada, no la ha escrito Claude.

${stalled ? `**${stalled.name}** es lo que más te está frenando: ${stalled.detail}.` : "No hay ningún ejercicio que Sterk marque como estancado."}

Para salir de ahí:

- Baja el peso un 10 % durante una semana y llega a **8 repeticiones** en todas las series.
- Vuelve a tu peso anterior y suma una repetición por sesión antes de subir la carga.

¿Te molesta algo al hacerlo o solo te falta fuerza al final?`;

const ROUTINE = `Respuesta simulada, no la ha escrito Claude. Rutina de tres días:

### Día 1 · Empuje
- Bench Press: 4 × 6–8, 180 lb
- Shoulder Press: 3 × 8–10, 95 lb
- Overhead Triceps Extension: 3 × 10–12, 50 lb

### Día 2 · Tirón
- Barbell Row: 4 × 6–8, 135 lb
- Lat Pulldown: 3 × 8–10, 120 lb
- Biceps Curl: 3 × 10–12, 30 lb

### Día 3 · Pierna
- Barbell Squat: 4 × 6–8, 225 lb
- Romanian Deadlift: 3 × 8–10, 185 lb
- Leg Extension: 3 × 12–15, 100 lb

Cuando completes todas las series en el máximo de repeticiones, sube 5 lb en la siguiente sesión.`;

const wait = (milliseconds, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, milliseconds);
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

// Devuelve una función con la forma de fetch para dársela al SDK. `onRequest` recibe la URL, las cabeceras y el cuerpo enviados.
export function simulatedClaude({ delay = 0, onRequest = () => {}, onCancel = () => {} } = {}) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    onRequest({ url: String(url), headers: new Headers(init.headers), body });
    const question = body.messages.at(-1).content.at(-1).text;
    const failure = FAILURES.find(([pattern]) => pattern.test(question));
    if (failure) return new Response(JSON.stringify({ type: "error", error: failure[2], request_id: "req_simulado" }), { status: failure[1], headers: { "Content-Type": "application/json", "x-should-retry": "false" } });

    const [, name, detail] = /^- (.+?) \[.*?\] ESTANCADO: (.+?)\. Mejor/m.exec(body.messages[0].content[0].text) || [];
    const text = /sonnet/.test(body.model) ? ROUTINE : CHAT(name && { name, detail });
    const pieces = text.match(/\S+\s*/g);
    const refused = /rechaza/i.test(question), cut = /cortada/i.test(question), drops = /se cae/i.test(question);
    const shown = refused ? [] : cut || drops ? pieces.slice(0, 25) : pieces;
    const cancel = new AbortController();
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (type, data) => controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`));
        try {
          send("message_start", { message: { id: "msg_simulado", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } });
          send("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
          send("ping", {});
          await wait(delay * 20, cancel.signal);
          send("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "simulada" } });
          send("content_block_stop", { index: 0 });
          send("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
          for (const piece of shown) {
            send("content_block_delta", { index: 1, delta: { type: "text_delta", text: piece } });
            if (delay) await wait(delay, cancel.signal);
          }
          if (drops) { controller.close(); return; }
          send("content_block_stop", { index: 1 });
          send("message_delta", { delta: { stop_reason: refused ? "refusal" : cut ? "max_tokens" : "end_turn" }, usage: { output_tokens: shown.length } });
          send("message_stop", {});
          controller.close();
        } catch { /* la persona detuvo la respuesta */ }
      },
      cancel() { cancel.abort(new Error("cancelado")); onCancel(); },
    });
    return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
}
