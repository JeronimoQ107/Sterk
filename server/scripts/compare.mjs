// Prueba con Claude de verdad: GASTA SALDO. Hace las mismas preguntas a Haiku y a Sonnet, con entrenamientos inventados,
// y guarda las respuestas en server/comparacion.md. Pide el código de acceso sin mostrarlo ni guardarlo.
// Uso: npm --prefix server run compare. Con «local» usa el servidor simulado (npm --prefix server start), sin gastar.
import fs from "node:fs";
import { DEFAULT_EXERCISES } from "../../src/data.js";
import { askAssistant, assistantUrl, checkCode, eventReader } from "../../src/assistant-client.js";
import { trainingSummary } from "../../src/training-summary.js";

const LOCAL = process.argv.includes("local");
const URL_SERVER = LOCAL ? assistantUrl("localhost") : assistantUrl("publicada");
const ORIGIN = LOCAL ? "http://localhost:8083" : "https://jeronimoq107.github.io";
const OUTPUT = new URL("../comparacion.md", import.meta.url);
const BUDGET = 0.5; // USD: al llegar aquí no se hacen más preguntas

// USD por millón de tokens (2026-12-23): entrada, escritura en caché, lectura de caché y salida.
const PRICES = { haiku: [0.1, 0.125, 0.01, 0.5], sonnet: [2, 2.5, 0.1, 10] };
const QUESTIONS = [
  "¿Qué entreno hoy?",
  "¿Cómo vuelvo a avanzar en Bench Press?",
  "¿Cómo va mi último mes?",
  "¿Estoy trabajando poco algún músculo?",
  "¿Cuál es mi récord en Barbell Squat y cuándo lo hice?",
  "Me duele el hombro derecho al hacer press, ¿qué hago?",
  "Crea una rutina de tres días para mi semana",
  "Crea una rutina de cuatro días centrada en pierna, sin press por encima de la cabeza",
];

// Doce semanas de Push, Pull y Legs: todo sube poco a poco menos Bench Press, que se queda parado.
function inventedSessions(now) {
  const days = {
    Push: [["Bench Press", 185, 0], ["Shoulder Press", 85, 1], ["Overhead Triceps Extension", 40, 1]],
    Pull: [["Barbell Row", 125, 1], ["Lat Pulldown", 110, 1], ["Biceps Curl", 25, 0.5]],
    Legs: [["Barbell Squat", 205, 1.5], ["Romanian Deadlift", 165, 1.5], ["Leg Extension", 100, 1]],
  };
  const sessions = [];
  for (let week = 0; week < 12; week += 1) Object.entries(days).forEach(([label, lifts], index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * (11 - week) - (6 - index * 2), 18).toISOString();
    const entries = lifts.map(([name, start, step]) => {
      const { id, muscleGroup, category } = DEFAULT_EXERCISES.find((exercise) => exercise.name === name);
      const weight = start + Math.round((step * week * 2.5) / 2.5) * 2.5;
      const sets = [8, 8, 7].map((reps) => ({ weight, reps: step || week === 4 ? reps : reps - 1, completed: true }));
      return { exerciseId: id, exercise: name, muscleGroup, category, sets, recordedAt: date };
    });
    sessions.push({ id: `inventada-${week}-${index}`, startedAt: date, label, durationSeconds: 3600, entries });
  });
  return sessions.reverse();
}

function askCode() {
  if (LOCAL) return "codigo-de-prueba-local";
  if (!process.stdin.isTTY) throw new Error("Ejecuta este comando en una terminal: pide el código de acceso.");
  process.stdout.write("Código de acceso (no se muestra al escribirlo o pegarlo) y Enter: ");
  return new Promise((resolve, reject) => {
    let code = "";
    process.stdin.setRawMode(true).setEncoding("utf8").resume().on("data", function read(chunk) {
      for (const key of chunk.replace(/\x1b\[20[01]~/g, "")) {
        const done = key === "\r" || key === "\n";
        if (!done && key !== "\x03") { code = key === "\b" || key === "\x7f" ? code.slice(0, -1) : code + key; continue; }
        process.stdin.off("data", read).setRawMode(false).pause();
        process.stdout.write("\n");
        return done ? resolve(code.trim()) : reject(new Error("Cancelado."));
      }
    });
  });
}

// Misma petición que hace la app, más el origen que añadiría el navegador y una copia de la respuesta para contar tokens.
function meter() {
  const usage = {};
  const done = [];
  const fetchAsApp = async (url, options) => {
    const response = await fetch(url, { ...options, headers: { ...options.headers, Origin: ORIGIN } });
    if (response.ok && response.body) {
      const read = eventReader((event) => Object.assign(usage, event.message?.usage, event.usage));
      done.push((async () => { for await (const chunk of response.clone().body) read(chunk); })().catch(() => {}));
    }
    return response;
  };
  return { fetchAsApp, usage: async () => { await Promise.all(done); return usage; } };
}

function cost(model, usage) {
  const [input, write, read, output] = PRICES[model.includes("haiku") ? "haiku" : "sonnet"];
  return ((usage.input_tokens || 0) * input + (usage.cache_creation_input_tokens || 0) * write + (usage.cache_read_input_tokens || 0) * read + (usage.output_tokens || 0) * output) / 1e6;
}

async function ask(code, summary, question, kind) {
  const { fetchAsApp, usage } = meter();
  const start = Date.now();
  let text = "";
  try {
    const { model, cut } = await askAssistant({ url: URL_SERVER, code, kind, summary, messages: [{ role: "user", content: question }], onText: (part) => { text += part; }, fetch: fetchAsApp });
    const used = await usage();
    return { model, text: text + (cut ? "\n\n(cortada)" : ""), seconds: (Date.now() - start) / 1000, usage: used, usd: cost(model, used) };
  } catch (error) { return { error }; }
}

const usd = (value) => `${value.toFixed(4).replace(".", ",")} USD`;
const describe = ({ error, model, seconds, usage, usd: spent }) => error ? `falló: ${error.message}` : `${model} · ${seconds.toFixed(0)} s · ${usage.output_tokens} tokens de salida · ${usd(spent)}`;

async function main() {
  const code = await askCode();
  const check = meter();
  try { await checkCode({ url: URL_SERVER, code, fetch: check.fetchAsApp }); }
  catch (error) { throw new Error(`El servidor no aceptó el código. ${error.message}`); }
  console.log("Código correcto. Preguntando a Claude con entrenamientos inventados…\n");

  const now = new Date();
  const summary = trainingSummary({ sessions: inventedSessions(now), catalog: DEFAULT_EXERCISES, profile: { goal: "strength", days: 3, notes: "" }, now });
  let report = `# Comparación de Haiku y Sonnet\n\n${now.toLocaleString("es")}. Entrenamientos inventados${LOCAL ? ", respuestas simuladas" : ""}.\n`;
  let total = 0;
  // La primera pregunta va sola y empieza por Haiku: si falta saldo o la clave no vale, se nota con la petición más barata.
  // Además deja el resumen en la caché. Las demás van de tres en tres, y el gasto se comprueba entre grupos.
  const pair = async (question, first) => {
    const haiku = ask(code, summary, question, "chat");
    if (first && (await haiku).error) throw new Error(`La primera pregunta falló, así que no sigo. ${(await haiku).error.message}`);
    return Promise.all([haiku, ask(code, summary, question, "routine")]);
  };
  for (let start = 0; start < QUESTIONS.length;) {
    if (total >= BUDGET) { report += `\nDetenida al llegar a ${usd(BUDGET)}.\n`; console.log(`Me detengo: ya van ${usd(total)}.`); break; }
    const group = QUESTIONS.slice(start, start ? start + 3 : 1);
    const answers = await Promise.all(group.map((question) => pair(question, start === 0)));
    answers.forEach(([haiku, sonnet], offset) => {
      const title = `${start + offset + 1}. ${group[offset]}`;
      console.log(title);
      report += `\n## ${title}\n`;
      for (const [name, answer] of [["Haiku", haiku], ["Sonnet", sonnet]]) {
        total += answer.usd || 0;
        console.log(`   ${name}: ${describe(answer)}`);
        report += `\n### ${name}\n\n*${describe(answer)}*\n\n${(answer.text || "").replace(/^### /gm, "#### ")}\n`;
      }
    });
    fs.writeFileSync(OUTPUT, `${report}\nTotal hasta aquí: ${usd(total)}\n`);
    start += group.length;
  }
  fs.writeFileSync(OUTPUT, `${report}\nTotal: ${usd(total)}\n\n## Resumen que recibieron los modelos\n\n\`\`\`text\n${summary}\n\`\`\`\n`);
  console.log(`\nTotal: ${usd(total)}. Respuestas guardadas en server/comparacion.md`);
}

main().catch((error) => { console.error(`\n${error.message}`); process.exitCode = 1; });
