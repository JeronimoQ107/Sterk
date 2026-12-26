// Prueba con Claude de verdad: GASTA SALDO (unos centavos). Hace cinco preguntas con entrenamientos inventados y comprueba que
// las propuestas llegan y la app las entiende. Las respuestas quedan en server/prueba-real.md. Pide el código de acceso sin
// mostrarlo ni guardarlo. Uso: npm --prefix server run check. Con «local» usa el servidor simulado (npm --prefix server start), sin gastar.
import fs from "node:fs";
import { DEFAULT_EXERCISES } from "../../src/data.js";
import { readProposal } from "../../src/assistant-cards.js";
import { askAssistant, assistantUrl, checkCode, conversationMessages, replyCost, requestKind } from "../../src/assistant-client.js";
import { applyChanges, exerciseDraft, targetText } from "../../src/routines.js";
import { liveText, trainingSummary } from "../../src/training-summary.js";
import { setWeightUnit, weightUnit } from "../../src/units.js";

const LOCAL = process.argv.includes("local");
const URL_SERVER = LOCAL ? assistantUrl("localhost") : assistantUrl("publicada");
const ORIGIN = LOCAL ? "http://localhost:8083" : "https://jeronimoq107.github.io";
const OUTPUT = new URL("../prueba-real.md", import.meta.url);

// Cada paso continúa la conversación anterior, menos los que ocurren durante un entrenamiento o cambian de unidad.
const STEPS = [
  { question: "¿Cómo vuelvo a avanzar en Bench Press?", expect: null },
  { question: "Crea una rutina de tres días para mi semana", expect: "plan" },
  { question: "Quita el peso muerto y añade algo de hombro", expect: "plan" },
  { question: "La máquina de Lat Pulldown está ocupada, cámbiame el ejercicio", expect: "changes", live: true },
  { question: "Prepárame un entrenamiento de empuje para hoy", expect: "plan", unit: "kg" },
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

// Misma petición que hace la app, más el origen que añadiría el navegador.
const fetchAsApp = (url, options) => fetch(url, { ...options, headers: { ...options.headers, Origin: ORIGIN } });

function liveSession(sessions) {
  const { entries } = sessions.find((session) => session.label === "Pull");
  const exercises = entries.map((entry) => exerciseDraft({ ...entry, sets: 3, repsMin: 8, repsMax: 10 }, entry, 0));
  exercises[0].sets[0].completed = true;
  return { id: "en-curso", startedAt: new Date(Date.now() - 15 * 60000).toISOString(), exerciseIndex: 1, exercises };
}

// Lo que vería la persona, en texto, o el motivo por el que la app no podría usarlo.
function describe(action, session) {
  const proposal = readProposal(action, DEFAULT_EXERCISES);
  if (!proposal) return { problem: "la app no entiende la propuesta" };
  if (proposal.type === "plan") {
    const items = proposal.plan.days.flatMap((day) => day.exercises), unknown = items.filter((item) => item.status !== "known").map((item) => item.exercise);
    return { type: "plan", problem: unknown.length ? `fuera del catálogo: ${unknown.join(", ")}` : "", text: [proposal.reason, ...proposal.plan.days.flatMap((day) => ["", `**${day.name}**`, ...day.exercises.map((item) => `- ${item.exercise}: ${targetText(item)}`)])].join("\n") };
  }
  if (proposal.type === "changes") {
    const { items, changed } = applyChanges(session, proposal.changes, { catalog: DEFAULT_EXERCISES, unit: action.unit });
    return { type: "changes", problem: changed ? "" : "ningún cambio se puede aplicar", text: [proposal.reason, "", ...items.map((item) => `- ${item.title}: ${item.problem || item.detail || ""}`)].join("\n") };
  }
  return { type: "profile", problem: "", text: JSON.stringify(proposal.profile) };
}

const usd = (value) => `${value.toFixed(4).replace(".", ",")} USD`;

async function main() {
  const code = await askCode();
  try { await checkCode({ url: URL_SERVER, code, fetch: fetchAsApp }); }
  catch (error) { throw new Error(`El servidor no aceptó el código. ${error.message}`); }
  console.log("Código correcto. Preguntando a Claude con entrenamientos inventados…\n");

  const now = new Date(), sessions = inventedSessions(now), turns = [];
  const summarize = () => trainingSummary({ sessions, catalog: DEFAULT_EXERCISES, profile: { goal: "strength", days: 3, minutes: 60 }, now });
  let report = `# Prueba del asistente\n\n${now.toLocaleString("es")}. Entrenamientos inventados${LOCAL ? ", respuestas simuladas" : ""}.\n`, total = 0, failures = 0;
  for (const [index, { question, expect, live, unit = "lb" }] of STEPS.entries()) {
    if (live || unit !== weightUnit()) turns.length = 0;
    setWeightUnit(unit);
    const session = live ? liveSession(sessions) : null, turn = { question, reply: "", kind: requestKind(question, live ? "chat" : turns.at(-1)?.kind) }, start = Date.now();
    turns.push(turn);
    console.log(`${index + 1}/${STEPS.length} ${question}`);
    // Un fallo aquí suele ser saldo, clave o un cambio en la API: no tiene sentido seguir gastando.
    const { model, usage, action } = await askAssistant({ url: URL_SERVER, code, kind: turn.kind, unit, summary: summarize(), now: liveText(session), messages: conversationMessages(turns), onText: (piece) => { turn.reply += piece; }, fetch: fetchAsApp });
    if (action) turn.action = { ...action, unit };
    const seen = action ? describe(turn.action, session) : { type: null, problem: "", text: turn.reply };
    const problem = seen.problem || (seen.type !== expect ? `se esperaba ${expect ? `una propuesta (${expect})` : "texto"} y llegó ${seen.type || "texto"}` : "");
    const spent = replyCost(model, usage);
    total += spent; failures += problem ? 1 : 0;
    const line = `${problem ? `REVISAR: ${problem}` : "bien"} · ${model} · ${((Date.now() - start) / 1000).toFixed(0)} s · ${usd(spent)}`;
    console.log(`   ${line}`);
    report += `\n## ${index + 1}. ${question}\n\n*${line}*\n\n${seen.text || JSON.stringify(action)}\n`;
    fs.writeFileSync(OUTPUT, `${report}\nTotal: ${usd(total)}\n`);
  }
  console.log(`\n${failures ? `${failures} de ${STEPS.length} para revisar` : "Todo bien"}. Total: ${usd(total)}. Respuestas en server/prueba-real.md`);
}

main().catch((error) => { console.error(`\n${error.message}`); process.exitCode = 1; });
