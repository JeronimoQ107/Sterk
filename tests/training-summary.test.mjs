// IA-01: el resumen que recibe el asistente sale de los cálculos de Sterk, no del modelo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EXERCISES } from '../src/data.js';
import { exerciseTrend, exerciseTrends, liveText, muscleBalance, suggestedQuestions, trainingSummary } from '../src/training-summary.js';
import { exerciseSeries } from '../src/progress.js';

const NOW = new Date(2026, 11, 23, 18);
const daysAgo = (days) => new Date(2026, 11, 23 - days, 10).toISOString();
const set = (weight, reps, completed = true) => ({ weight, reps, completed });
const entry = (id, sets, extra = {}) => { const exercise = DEFAULT_EXERCISES.find((item) => item.id === id); return { exerciseId: id, exercise: exercise.name, muscleGroup: exercise.muscleGroup, category: exercise.category, sets, recordedAt: daysAgo(0), ...extra }; };
const session = (days, entries, extra = {}) => ({ id: `s${days}`, startedAt: daysAgo(days), label: 'Push', durationSeconds: 3600, entries, ...extra });
const bench = DEFAULT_EXERCISES.find((item) => item.name === 'Bench Press').id;
const pullUp = DEFAULT_EXERCISES.find((item) => item.name === 'Pull-Up').id;
const curl = DEFAULT_EXERCISES.find((item) => item.muscleGroup === 'biceps').id;
const trendOf = (sessions, id = bench) => exerciseTrend(exerciseSeries(sessions, id), NOW);

test('a lift is stalled only after four sessions and three weeks without beating its best', () => {
  const at = (days, reps) => session(days, [entry(bench, [set(185, reps)])]);
  assert.equal(trendOf([at(30, 8), at(24, 6), at(16, 6), at(8, 7), at(2, 6)]).status, 'stalled');
  // Cuatro sesiones, pero en menos de tres semanas.
  assert.equal(trendOf([at(12, 8), at(9, 6), at(6, 6), at(4, 7), at(2, 6)]).status, 'steady');
  // Repetir la mejor marca sin superarla también es estancarse.
  assert.equal(trendOf([at(30, 8), at(24, 8), at(16, 8), at(8, 8), at(2, 8)]).status, 'stalled');
  assert.equal(trendOf([at(30, 5), at(24, 6), at(16, 6), at(8, 7), at(2, 8)]).status, 'rising');
  assert.equal(trendOf([at(8, 7), at(2, 8)]).status, 'few');
  assert.equal(trendOf([at(90, 8), at(85, 6), at(80, 6), at(75, 7), at(60, 6)]).status, 'idle');
});

test('exercises without load are compared by reps, and marked sets with zero reps never count', () => {
  const at = (days, reps) => session(days, [entry(pullUp, [set(0, reps)])]);
  const trend = trendOf([at(30, 12), at(24, 10), at(16, 10), at(8, 11), at(2, 10)], pullUp);
  assert.equal(trend.field, 'maxReps');
  assert.equal(trend.status, 'stalled');
  const text = trainingSummary({ sessions: [at(2, 10), session(1, [entry(bench, [set(300, 0), set(200, 5, false)])])], catalog: DEFAULT_EXERCISES, now: NOW });
  assert.match(text, /10 reps sin carga/);
  assert.doesNotMatch(text, /300|200×5/);
});

test('left and right are reported separately', () => {
  const sides = (left, right) => ({ sides: { left: set(30, left), right: set(30, right) }, completed: true });
  const sessions = [session(2, [entry(curl, [sides(10, 8)])])];
  assert.deepEqual(exerciseTrends(sessions, NOW).map(({ side }) => side), ['left', 'right']);
  const text = trainingSummary({ sessions, catalog: DEFAULT_EXERCISES, now: NOW });
  assert.match(text, /I 30×10 D 30×8/);
  assert.match(text, /lado izquierdo.*30×10/);
  assert.match(text, /lado derecho.*30×8/);
});

test('muscle groups compare two 28-day windows without overlap and show idle days', () => {
  const sessions = [27, 28, 55, 56].map((days) => session(days, [entry(bench, [set(100, 10)])]));
  const chest = muscleBalance(sessions, NOW).find(({ id }) => id === 'chest');
  assert.deepEqual(chest, { id: 'chest', recent: 1, previous: 2, idle: 27 });
  assert.equal(muscleBalance(sessions, NOW).find(({ id }) => id === 'calves').idle, null);
});

test('the summary includes profile, catalog, routines and months, and is stable within a day', () => {
  const input = {
    sessions: [session(2, [entry(bench, [set(182.5, 6), set(180, 6)])], { plan: { id: 'r', day: 0 } }), session(40, [entry(bench, [set(150, 6)])])],
    catalog: [...DEFAULT_EXERCISES, { id: 'custom-1', name: 'Press\nraro', muscleGroup: 'chest', category: 'push' }],
    profile: { goal: 'strength', days: 4, minutes: 45, equipment: 'home', notes: 'Hombro\n\nderecho' },
    routines: [{ id: 'r', name: 'Fuerza', updatedAt: daysAgo(10), days: [{ name: 'Empuje', exercises: [{ exerciseId: bench, exercise: 'Bench Press', sets: 3, repsMin: 5, repsMax: 5, weight: 150, since: daysAgo(10) }] }, { name: 'Tirón', exercises: [{ exerciseId: 'lat-pulldown', exercise: 'Lat Pulldown', sets: 3, repsMin: 8, repsMax: 12 }] }] }],
  };
  const text = trainingSummary({ ...input, now: NOW });
  assert.match(text, /miércoles, 23 de diciembre de 2026/);
  assert.match(text, /Objetivo: Ganar fuerza\nDías disponibles por semana: 4\nTiempo por entrenamiento: 45 minutos\nEquipo: En casa, sin equipo\nMolestias o límites: Hombro derecho/);
  assert.match(text, /## Rutinas guardadas\n- «Fuerza» \(la que sigue ahora\)\n  Día 1, Empuje \(hecho hace 2 días\): Bench Press 3 × 5 · 182,5 lb\n  Día 2, Tirón \(sin hacer; es el que toca\)/);
  assert.match(text, /- dic de 2026: 1 entrenamiento, 2 series, 2\.175 lb de volumen\. Bench Press 219\n- nov de 2026: 1 entrenamiento, 1 serie, 900 lb de volumen\. Bench Press 180/);
  assert.match(text, /182,5×6, 180×6/);
  assert.match(text, /Pecho: .*Press raro/);
  assert.equal(text, trainingSummary({ ...input, now: new Date(2026, 11, 23, 22) }));
});

test('the workout in progress says what is done, what is left and where the person is', () => {
  const part = (weight, reps, completed) => ({ weight, reps, completed });
  const active = { startedAt: daysAgo(3), clockStartedAt: new Date(+NOW - 32 * 60000).toISOString(), exerciseIndex: 1, exercises: [
    { exercise: 'Bench Press', status: 'registered', sets: [set(185, 5)] },
    { exercise: 'Shoulder Press', status: 'pending', target: { repsMin: 6, repsMax: 8 }, sets: [set(95, 8), set(95, 8, false)] },
    { exercise: 'Lateral Raise', status: 'pending', sets: [{ sides: { left: part(20, 12, false), right: part(15, 12, false) }, completed: false }] },
    { exercise: 'Face Pull', status: 'skipped', sets: [set(20, 12, false)] },
  ] };
  assert.equal(liveText(active, NOW), 'Entrenamiento en curso, empezado hace 32 min:\n- Bench Press: terminado, 185×5\n- Shoulder Press [ahora mismo]: 1 de 2 series hechas (95×8); faltan 95×8. Objetivo: 6–8 repeticiones\n- Lateral Raise: sin empezar, 1 serie: 20×12 y 15×12\n- Face Pull: omitido');
  assert.equal(liveText(null), '');
  assert.match(liveText({ startedAt: daysAgo(0), exercises: [] }, NOW), /sin ejercicios/);
  // Las sugerencias pasan a ser las que hacen falta entre series.
  assert.match(suggestedQuestions([], { now: NOW, active })[0], /Shoulder Press está ocupada/);
});

test('a long history stays small enough to be cheap to send', () => {
  const sessions = Array.from({ length: 300 }, (_, index) => session(index, Array.from({ length: 7 }, (_, slot) => entry(DEFAULT_EXERCISES[(index * 7 + slot) % DEFAULT_EXERCISES.length].id, [set(100, 10), set(100, 9), set(95, 9), set(95, 8)]))));
  const { length } = trainingSummary({ sessions, catalog: DEFAULT_EXERCISES, now: NOW });
  assert(length < 40000, `${length} caracteres`);
  // Ni con muchas rutinas enormes se acerca al límite del servidor (60.000), que dejaría el asistente sin responder.
  const routines = Array.from({ length: 20 }, (_, id) => ({ id: `${id}`, name: 'x'.repeat(60), updatedAt: daysAgo(id), days: Array.from({ length: 7 }, () => ({ name: 'y'.repeat(60), exercises: Array.from({ length: 12 }, (_, slot) => ({ exerciseId: DEFAULT_EXERCISES[slot].id, exercise: 'Overhead Triceps Extension', sets: 4, repsMin: 10, repsMax: 12, weight: 102.5, since: daysAgo(400) })) })) }));
  const full = trainingSummary({ sessions, catalog: DEFAULT_EXERCISES, routines, now: NOW }).length;
  assert(full < 58000, `${full} caracteres`);
});

test('without history it says so and still offers the catalog', () => {
  const text = trainingSummary({ sessions: [], catalog: DEFAULT_EXERCISES, now: NOW });
  assert.match(text, /Todavía no hay entrenamientos guardados/);
  assert.match(text, /Bench Press/);
  assert.equal(suggestedQuestions([], { now: NOW })[0], 'Crea una rutina para mi semana');
});

test('the suggested questions name a stalled exercise and the routine in use', () => {
  const at = (days, reps) => session(days, [entry(bench, [set(185, reps)])]);
  const sessions = [at(30, 8), at(24, 6), at(16, 6), at(8, 7), at(2, 6)];
  assert.equal(suggestedQuestions(sessions, { now: NOW })[2], '¿Cómo vuelvo a avanzar en Bench Press?');
  assert.match(suggestedQuestions(sessions, { now: NOW, routines: [{ id: 'r', name: 'Fuerza', updatedAt: daysAgo(1), days: [] }] })[1], /«Fuerza»/);
});
