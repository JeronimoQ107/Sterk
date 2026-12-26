// MET-03, LOAD-01, UX-03 y DATA-04: reglas sin interfaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agoText, backupName, backupStatus, deliverBackup } from '../src/backup.js';
import { comparisonList } from '../src/dashboard.js';
import { loadText } from '../src/format.js';
import { compareEntries, compareEntry, frequentExercises, sharedVolume } from '../src/progress.js';
import { currentRoutine, exerciseDraft, itemsFromEntries, lastDone, nextDay, normalizeRoutine, routineItem } from '../src/routines.js';

const DAY = 864e5, NOW = new Date(2026, 11, 25, 12).getTime();
const at = (days) => new Date(NOW - days * DAY).toISOString();
const set = (weight, reps, completed = true) => ({ weight, reps, completed });
const sided = (left, right) => ({ sides: { left: set(...left), right: set(...right) }, completed: true });
const entry = (exerciseId, days, sets) => ({ exerciseId, exercise: exerciseId, recordedAt: at(days), sets, volume: sets.reduce((sum, item) => sum + (item.sides ? 0 : item.weight * item.reps), 0) });

test('each exercise is compared with its own last time, by its best set', () => {
  const earlier = [entry('bench-press', 9, [set(200, 5)]), entry('bench-press', 3, [set(100, 8), set(100, 6)])];
  const result = (...sets) => { const { status, change } = compareEntry(entry('bench-press', 0, sets), earlier); return [status, change.unit, Math.round(change.value)]; };
  assert.deepEqual(result(set(100, 10)), ['up', 'reps', 2]);
  assert.deepEqual(result(set(105, 8)), ['up', 'lb', 5]);
  assert.deepEqual(result(set(90, 8)), ['down', 'lb', -10]);
  assert.deepEqual(result(set(100, 8), set(100, 8), set(100, 8)), ['same', 'reps', 0]);
  assert.deepEqual(result(set(110, 8), set(110, 3, false)), ['up', 'lb', 10]);
  assert.deepEqual(result(set(110, 6)), ['up', '%', 4]);
  assert.equal(result(set(120, 1))[0], 'down');
  assert.equal(result(set(103, 7))[0], 'same', 'un cambio menor del 1 % no es una mejora');
});

test('what cannot be compared is a first time, and pending or empty sets are ignored', () => {
  assert.equal(compareEntry(entry('row', 0, [set(50, 5)]), []).status, 'first');
  assert.equal(compareEntry(entry('row', 0, [set(50, 0), set(50, 5, false)]), []), null);
  assert.equal(compareEntry(entry('row', 0, [set(50, 5)]), [entry('row', 2, [sided([20, 5], [20, 5])])]).status, 'first', 'con lados y sin lados no se mezclan');
  assert.equal(compareEntry(entry('row', 0, [sided([20, 9], [20, 8])]), [entry('row', 2, [sided([20, 8], [20, 8])])]).change.value, 1);
});

test('bodyweight compares repetitions, or the added weight when there is any', () => {
  const pull = (sets) => entry('pull-up', 0, sets), before = [entry('pull-up', 2, [set(0, 8)])];
  assert.deepEqual((({ status, change, bodyweight }) => [status, change.unit, change.value, bodyweight])(compareEntry(pull([set(0, 10)]), before)), ['up', 'reps', 2, true]);
  const result = (sets, earlier) => (({ status, change }) => [status, change.unit, change.value])(compareEntry(pull(sets), [entry('pull-up', 2, earlier)]));
  assert.deepEqual(result([set(10, 8)], [set(0, 8)]), ['up', 'lb', 10]);
  assert.deepEqual(result([set(10, 6), set(0, 12)], [set(0, 9), set(10, 6)]), ['up', 'reps', 3], 'se compara con la serie del mismo peso');
  assert.deepEqual(result([set(20, 5), set(10, 10)], [set(20, 5)]), ['up', 'reps', 5]);
  assert.deepEqual(result([set(0, 9)], [set(0, 9), set(0, 7)]), ['same', 'reps', 0]);
  assert.deepEqual(result([set(0, 7)], [set(0, 9)]), ['down', 'reps', -2]);
  assert.deepEqual(result([set(0, 9)], [set(0, 9), set(10, 9)]), ['down', 'lb', -10]);
  // Más repeticiones con menos peso, o al revés: sin saber el peso del cuerpo no se puede decir qué es mejor.
  assert.deepEqual(result([set(0, 12)], [set(0, 9), set(10, 6)]), ['mixed', 'load', 0]);
  assert.deepEqual(result([set(25, 5)], [set(10, 8)]), ['mixed', 'load', 0]);
  const html = comparisonList(compareEntries([pull([set(10, 8)])], before));
  assert.match(html, /\+10 × 8 · antes × 8.*\+10 lb/s);
  assert.match(html, /1 de 1 mejora</);
  assert.match(comparisonList(compareEntries([pull([set(10, 6)])], before)), /\+10 × 6 · antes × 8.*Otra carga/s);
  assert.equal(comparisonList([compareEntry(pull([set(0, 5)]), [])]), '', 'sin nada anterior no hay lista');
});

test('shared volume leaves out what only one of the workouts has', () => {
  const today = [entry('a', 0, [set(10, 10)]), entry('b', 0, [set(50, 10)])], before = [entry('a', 3, [set(10, 8)]), entry('c', 3, [set(90, 10)])];
  assert.deepEqual(sharedVolume(today, before), { exercises: 1, now: 100, before: 80 });
  assert.equal(sharedVolume([entry('b', 0, [set(50, 10)])], before), null);
});

test('the most used exercises are the ones of the last 90 days', () => {
  const entries = [entry('a', 1, []), entry('b', 2, []), entry('b', 5, []), entry('c', 3, []), ...[100, 101, 102].map((days) => entry('old', days, []))];
  assert.deepEqual(frequentExercises(entries, 8, NOW), ['b', 'a', 'c']);
  assert.deepEqual(frequentExercises(entries, 1, NOW), ['b']);
});

test('loads are written with the added weight only for bodyweight', () => {
  assert.deepEqual([loadText(62.5, 8), loadText(0, 8), loadText(0, 12, true), loadText(25, '8, 7', true)], ['62,5 × 8', '0 × 8', '× 12', '+25 × 8, 7']);
  assert.equal(exerciseDraft(routineItem({ id: 'push-up', name: 'Push-Up' })).sets[0].weight, 0);
  assert.equal(exerciseDraft(routineItem({ id: 'bench-press', name: 'Bench Press' })).sets[0].weight, 25);
});

const routine = (days) => normalizeRoutine({ id: 'r', name: 'R', days: days.map(([id, count = 1]) => ({ ...(id ? { id } : {}), name: id || 'x', exercises: Array.from({ length: count }, () => ({ exerciseId: 'a', exercise: 'A' })) })) });
const done = (day, dayId, days = 1) => ({ startedAt: at(days), plan: { id: 'r', day, ...(dayId ? { dayId } : {}) } });
test('the next day follows the day itself when the routine changes, and skips empty days', () => {
  const three = routine([['a'], ['b'], ['c']]);
  assert.equal(nextDay(three, [done(1, 'b')]), 2);
  assert.equal(nextDay(three, [done(2, 'c')]), 0);
  assert.equal(nextDay(routine([['b'], ['c']]), [done(1, 'b')]), 1, 'se quitó un día anterior');
  assert.equal(nextDay(routine([['a'], ['c']]), [done(1, 'b')]), 1, 'se quitó el último hecho: toca el que ocupa su lugar');
  assert.equal(nextDay(routine([['a', 0], ['b', 0], ['c']]), []), 2);
  assert.equal(nextDay(routine([['a', 0]]), []), 0);
  // Entrenamientos y rutinas de 1.15.0 a 1.17.0, sin identificador de día.
  assert.equal(nextDay(routine([[], [], []]), [done(0)]), 1);
  assert.equal(nextDay(three, [done(0)]), 1);
  assert.deepEqual([lastDone(three, 1, [done(0, 'b')]), lastDone(three, 0, [done(0, 'b')])], [at(1), null]);
});
test('an empty new routine does not replace the one in use', () => {
  const used = { ...routine([['a']]), updatedAt: at(30) }, empty = { ...routine([['z', 0]]), id: 'n', updatedAt: at(0) };
  assert.equal(currentRoutine([used, empty], []).id, 'r');
});
test('a workout saved as a routine keeps its sets and repetitions', () => {
  const items = itemsFromEntries([entry('bench-press', 1, [set(100, 8), set(100, 6), set(100, 0)]), entry('bench-press', 1, [set(1, 1)]), entry('pull-up', 1, [set(0, 5, false)])]);
  assert.deepEqual(items.map(({ exerciseId, sets, repsMin, repsMax, bodyweight }) => [exerciseId, sets, repsMin, repsMax, bodyweight]), [['bench-press', 3, 6, 8, undefined], ['pull-up', 1, 8, 12, true]]);
});

const sessions = (count, days = 0) => Array.from({ length: count }, (_, index) => ({ startedAt: at(days + index), endedAt: at(days + index) }));
test('the reminder depends on what would be lost', () => {
  const due = (list, settings) => backupStatus(list, settings, NOW).due;
  assert.deepEqual([due(sessions(2)), due(sessions(3))], [false, true]);
  assert.deepEqual([due(sessions(11), { lastBackupAt: at(20) }), due(sessions(12), { lastBackupAt: at(20) })], [false, true]);
  assert.deepEqual([due(sessions(1), { lastBackupAt: at(29) }), due(sessions(1), { lastBackupAt: at(30) }), due(sessions(5, 40), { lastBackupAt: at(35) })], [false, true, false]);
  assert.deepEqual([due(sessions(9), { backupSnoozedAt: at(6) }), due(sessions(9), { backupSnoozedAt: at(8) })], [false, true]);
  assert.equal(due(sessions(9), { lastBackupAt: 'roto', backupSnoozedAt: 'roto' }), true);
  assert.deepEqual([agoText(at(0), NOW), agoText(at(1), NOW), agoText(at(4), NOW)], ['hoy', 'ayer', 'hace 4 días']);
});

test('the file carries the date of the device, not the UTC one', () => {
  assert.equal(backupName(new Date(2026, 0, 5, 23, 50)), 'sterk-backup-2026-01-05.json');
});

test('the copy is shared on a phone, downloaded elsewhere, and closing the menu is not a copy', async () => {
  const links = [], original = { ...globalThis }, touch = { value: true };
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const browser = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  define('document', { createElement: () => ({ click() { links.push(this.download); }, remove() {} }), body: { append() {} } });
  define('window', { setTimeout() {} });
  define('matchMedia', () => ({ matches: touch.value }));
  const share = (action, canShare = true) => define('navigator', { canShare: () => canShare, share: action });
  const fail = (name) => async () => { throw Object.assign(new Error(name), { name }); };
  try {
    let shared = null;
    share(async ({ files }) => { shared = files[0]; });
    assert.equal(await deliverBackup({ app: 'Sterk', entries: [] }), 'shared');
    assert.match(shared.name, /^sterk-backup-\d{4}-\d{2}-\d{2}\.json$/);
    assert.deepEqual(JSON.parse(await shared.text()), { app: 'Sterk', entries: [] });
    share(fail('AbortError'));
    assert.equal(await deliverBackup({}), 'cancelled');
    assert.equal(links.length, 0);
    share(fail('NotAllowedError'));
    assert.equal(await deliverBackup({}), 'downloaded');
    share(async () => {}, false);
    assert.equal(await deliverBackup({}), 'downloaded');
    touch.value = false;
    share(async () => assert.fail('en un ordenador se descarga'));
    assert.equal(await deliverBackup({}), 'downloaded');
    assert.equal(links.length, 3);
  } finally {
    for (const name of ['document', 'window', 'matchMedia']) if (name in original) define(name, original[name]); else delete globalThis[name];
    if (browser) Object.defineProperty(globalThis, 'navigator', browser);
  }
});
