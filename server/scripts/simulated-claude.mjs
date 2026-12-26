// Imitación de POST /v1/messages con los mismos eventos SSE. Los textos son fijos y se anuncian como simulados.
// Con herramientas, «rutina» o «entrenamiento» proponen un plan; «ocupada», «minutos» o «peso», cambios en el entrenamiento en curso;
// «recuerda», un perfil. Palabras en la pregunta que provocan un fallo: «sin saldo», «saturado», «sin clave», «rechaza», «cortada», «se cae».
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

const exercise = (ejercicio, series, reps_min, reps_max, peso_lb, subir_lb) => ({ ejercicio, series, reps_min, reps_max, ...(peso_lb ? { peso_lb, subir_lb } : {}) });
const DAYS = [
  { nombre: "Empuje", ejercicios: [exercise("Bench Press", 4, 6, 8, 165, 5), exercise("Shoulder Press", 3, 8, 10, 95, 5), exercise("Lateral Raise", 3, 12, 15), exercise("Overhead Triceps Extension", 3, 10, 12, 50, 2.5)] },
  { nombre: "Tirón", ejercicios: [exercise("Barbell Row", 4, 6, 8, 135, 5), exercise("Lat Pulldown", 3, 8, 10, 120, 5), exercise("Face Pull", 3, 12, 15), exercise("Biceps Curl", 3, 10, 12, 30, 2.5)] },
  { nombre: "Pierna", ejercicios: [exercise("Barbell Squat", 4, 6, 8, 225, 5), exercise("Romanian Deadlift", 3, 8, 10, 185, 5), exercise("Leg Extension", 3, 12, 15, 100, 5), exercise("Standing Calf Raise", 3, 12, 15)] },
];

// Elige una propuesta como lo haría el modelo, a partir de la pregunta y de lo que la acompaña. Null: responde con texto.
function propose(question, { live, last, routine }) {
  const motivo = (value) => `Propuesta simulada, no la ha escrito Claude. ${value}`;
  if (/recuerda/i.test(question)) return { name: "guardar_perfil", input: { motivo: motivo("Lo tendré en cuenta en tus rutinas."), objetivo: "muscle", dias: 4, minutos: 60, equipo: "gym", notas: "Molestia en el hombro derecho" } };
  if (live && /ocupad|minutos|peso|cansad|cambia/i.test(question)) {
    const pending = [...live.matchAll(/^- (.+?)(?: \[ahora mismo\])?: sin empezar/gm)].map(([, name]) => name), now = /^- (.+?) \[ahora mismo\]/m.exec(live)?.[1];
    return { name: "ajustar_entrenamiento", input: { motivo: motivo("Mantienes el trabajo de hoy sin esperar."), cambios: [
      ...(now ? [{ accion: "sustituir", ejercicio: now, por: "Chest Press Machine", peso_lb: 140 }] : []),
      ...(pending.filter((name) => name !== now).slice(0, 1).map((ejercicio) => ({ accion: "ajustar", ejercicio, series: 2, reps_min: 10, reps_max: 12 }))),
      { accion: "anadir", ejercicio: "Face Pull", series: 3, reps_min: 12, reps_max: 15 },
    ] } };
  }
  if (!/rutina|entrenamiento|entreno|plan/i.test(question) && last?.name !== "proponer_plan") return null;
  if (/hoy|un entrenamiento/i.test(question)) return { name: "proponer_plan", input: { motivo: motivo("Espalda es lo que más días lleva sin trabajar."), nombre: "Tirón de hoy", dias: [DAYS[1]] } };
  const days = /cuatro|4/.test(question) ? [...DAYS, { nombre: "Extra", ejercicios: [exercise("Pull-Up", 3, 5, 8), exercise("Ejercicio inventado", 3, 8, 10)] }] : DAYS;
  return { name: "proponer_plan", input: { motivo: motivo("Tres días que reparten empuje, tirón y pierna, con más series de espalda."), nombre: "Empuje, tirón y pierna", ...(routine && /cambia|cuatro/i.test(question) ? { reemplaza: routine } : {}), dias: days } };
}

// Con las herramientas en kilogramos, los mismos ejemplos pasan a pesos de gimnasio en esa unidad.
const inKilos = (input) => JSON.parse(JSON.stringify(input), function (key, value) {
  if (key === "peso_lb") { this.peso_kg = Math.round((value * 0.4536) / 2.5) * 2.5; return undefined; }
  if (key === "subir_lb") { this.subir_kg = value / 2; return undefined; }
  return value;
});

const wait = (milliseconds, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, milliseconds);
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

// Devuelve una función con la forma de fetch para dársela al SDK. `onRequest` recibe la URL, las cabeceras y el cuerpo enviados.
export function simulatedClaude({ delay = 0, onRequest = () => {}, onCancel = () => {} } = {}) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    onRequest({ url: String(url), headers: new Headers(init.headers), body });
    const latest = body.messages.at(-1).content, question = latest.at(-1).text;
    const failure = FAILURES.find(([pattern]) => pattern.test(question));
    if (failure) return new Response(JSON.stringify({ type: "error", error: failure[2], request_id: "req_simulado" }), { status: failure[1], headers: { "Content-Type": "application/json", "x-should-retry": "false" } });

    const [, name, detail] = /^- (.+?) \[.*?\] ESTANCADO: (.+?)\. Mejor/m.exec(body.messages[0].content[0].text) || [];
    const summary = body.messages[0].content[0].text;
    const proposal = body.tools && propose(question, {
      live: latest.find((block) => block.text?.startsWith("<ahora>"))?.text,
      last: body.messages.at(-2)?.content.find((block) => block.type === "tool_use"),
      routine: /## Rutinas guardadas\n- «(.+?)»/.exec(summary)?.[1],
    });
    if (proposal && JSON.stringify(body.tools).includes('"peso_kg"')) proposal.input = inKilos(proposal.input);
    const text = /sonnet/.test(body.model) ? ROUTINE : CHAT(name && { name, detail });
    const pieces = proposal ? JSON.stringify(proposal.input).match(/[\s\S]{1,14}/g) : text.match(/\S+\s*/g);
    const refused = /rechaza/i.test(question), cut = /cortada/i.test(question), drops = /se cae/i.test(question);
    const shown = refused ? [] : cut || drops ? pieces.slice(0, 25) : pieces;
    const cancel = new AbortController();
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (type, data) => controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`));
        try {
          send("message_start", { message: { id: "msg_simulado", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 180, cache_creation_input_tokens: 6200, cache_read_input_tokens: 0, output_tokens: 1 } } });
          send("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
          send("ping", {});
          await wait(delay * 20, cancel.signal);
          send("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "simulada" } });
          send("content_block_stop", { index: 0 });
          send("content_block_start", { index: 1, content_block: proposal ? { type: "tool_use", id: "toolu_simulado", name: proposal.name, input: {} } : { type: "text", text: "" } });
          for (const piece of shown) {
            send("content_block_delta", { index: 1, delta: proposal ? { type: "input_json_delta", partial_json: piece } : { type: "text_delta", text: piece } });
            if (delay) await wait(delay, cancel.signal);
          }
          if (drops) { controller.close(); return; }
          send("content_block_stop", { index: 1 });
          send("message_delta", { delta: { stop_reason: refused ? "refusal" : cut ? "max_tokens" : proposal ? "tool_use" : "end_turn" }, usage: { output_tokens: 300 + shown.length } });
          send("message_stop", {});
          controller.close();
        } catch { /* la persona detuvo la respuesta */ }
      },
      cancel() { cancel.abort(new Error("cancelado")); onCancel(); },
    });
    return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
}
