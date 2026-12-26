// QA-03: datos creados con el storage.js real de cada versión que cambió cómo se guardan. Son un solo dispositivo inventado que
// pasó por todas (V0, V1.0, V1.1, V1.2, V1.3, V1.5 y V1.17.0): cada archivo contiene lo anterior más lo que escribió su versión.
// Los de V1.7.3 y V1.14.0 son independientes y se usan también en otras pruebas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { countsSet, entryTotals, setReps } from '../src/sets.js';

const memory = new Map();
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => { memory.set(key, String(value)); }, removeItem: (key) => { memory.delete(key); }, key: (index) => [...memory.keys()][index] ?? null, get length() { return memory.size; } };

const folder = new URL('./fixtures/', import.meta.url);
const read = (file) => JSON.parse(fs.readFileSync(new URL(file, folder), 'utf8'));
// Abrir la app importa el módulo: cada apertura es una copia nueva, como al volver a cargarla.
let opened = 0;
const open = async () => (await import(`../src/storage.js?open=${opened += 1}`)).storage;
const load = async (file) => { memory.clear(); Object.entries(read(file)).forEach(([key, value]) => memory.set(key, value)); const storage = await open(); storage.checkData(); return storage; };
const contents = () => Object.fromEntries([...memory].sort());
const everything = (storage) => structuredClone({ entries: storage.getEntries(), sessions: storage.getCompletedSessions(), active: storage.getActiveSession(), custom: storage.getExerciseCatalog({ includeArchived: true }).filter((item) => item.custom), routines: storage.getRoutines(), settings: storage.getSettings() });

// Lo que escribió cada versión, calculado a mano: [versión, registro, ejercicio, series que cuentan, repeticiones, volumen].
const WRITTEN = [
  ['0', 'v0-1', 'bench-press', 3, 24, 3240], ['0', 'v0-2', 'power-squat', 2, 10, 2000],
  ['1.0', 'v10-1', 'lat-pulldown', 2, 22, 2200],
  ['1.1', 'v11-1', 'leg-curl', 2, 22, 1860],
  ['1.2', 'v12-1', 'custom-prueba', 2, 19, 1187.5],
  ['1.3', 'v13-1', 'bench-press', 2, 14, 2030], ['1.3', 'v13-2', 'custom-prueba', 2, 27, 1035],
  ['1.5', 'v15-1', 'leg-extension', 1, 12, 1320],
  ['1.17.0', 'v117-1', 'bench-press', 2, 16, 2400], ['1.17.0', 'v117-2', 'pull-up', 2, 15, 60],
];
const VERSIONS = [...new Set(WRITTEN.map(([version]) => version))];
const SESSIONS = { '1.0': 'v10-s', 1.1: 'v11-s', 1.2: 'v12-s', 1.3: 'v13-s', 1.5: 'v15-s', '1.17.0': 'v117-s' };
const ACTIVE = { '1.0': 'v10-a', 1.1: 'v10-a', 1.2: 'v10-a', 1.3: 'v10-a', 1.5: 'v15-a', '1.17.0': 'v117-a' };

for (const [position, version] of VERSIONS.entries()) {
  const file = `storage-v${version}.json`, until = VERSIONS.slice(0, position + 1);
  test(`V${version}: every entry, session, set, side, own exercise and active session is read`, async () => {
    const storage = await load(file), { entries, sessions, active, custom, routines } = everything(storage);
    const rows = entries.map((entry) => [entry.id, entry.exerciseId, entry.sets.filter(countsSet).length, entry.sets.reduce((sum, set) => sum + setReps(set), 0), entry.volume]);
    assert.deepEqual(rows, WRITTEN.filter(([from]) => until.includes(from)).map(([, ...row]) => row));
    assert.deepEqual(sessions.map((session) => session.id).sort(), until.map((from) => SESSIONS[from]).filter(Boolean).sort());
    assert.equal(active?.id, ACTIVE[version]);
    assert.deepEqual(custom.map((item) => [item.id, item.archived]), position >= VERSIONS.indexOf('1.2') ? [['custom-prueba', false], ['custom-archivado', true]] : []);
    assert.deepEqual(routines.map((routine) => routine.days.map((day) => day.exercises.length)), version === '1.17.0' ? [[2, 1]] : []);
    if (position >= VERSIONS.indexOf('1.3')) assert.deepEqual(entries.find((entry) => entry.id === 'v13-2').sets[1].sides, { left: { weight: 40, reps: 8, completed: true }, right: { weight: 35, reps: 0, completed: false } });
    assert.equal(entryTotals(entries).volume, rows.reduce((sum, row) => sum + row[4], 0));
  });
}

for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.json'))) {
  test(`${file}: opening the app does not rewrite anything`, async () => {
    await load(file);
    const before = read(file), after = contents();
    // V0 se copia a la clave nueva; el original se queda donde estaba.
    if (file === 'storage-v0.json') { assert.deepEqual(JSON.parse(after['sterk:v1:workout-entries']), JSON.parse(before['gym-tracker:v0:workout-entries'])); delete after['sterk:v1:workout-entries']; }
    assert.deepEqual(after, before);
  });

  test(`${file}: finishing another workout and correcting one keep the rest`, async () => {
    const storage = await load(file), before = everything(storage);
    storage.saveWorkoutEntry({ id: 'nuevo', sessionId: 'nueva', recordedAt: '2027-01-02T10:00:00.000Z', exerciseId: 'bench-press', exercise: 'Bench Press', muscleGroup: 'chest', category: 'push', sets: [{ weight: 100, reps: 5, completed: true }] });
    storage.saveCompletedSession({ id: 'nueva', categoryTags: ['push'], categoryLabel: 'Push', startedAt: '2027-01-02T10:00:00.000Z', endedAt: '2027-01-02T10:30:00.000Z', durationSeconds: 1800, exerciseCount: 1, setCount: 1, repCount: 5, volume: 500 });
    storage.saveSettings({ lastBackupAt: '2027-01-02T10:30:00.000Z' });
    storage.updateHistoryEntry('nuevo', [{ weight: 100, reps: 6, completed: true }]);
    const after = everything(await open());
    assert.deepEqual(after.entries.filter((entry) => entry.id !== 'nuevo'), before.entries);
    assert.deepEqual(after.sessions.filter((session) => session.id !== 'nueva'), before.sessions);
    assert.deepEqual([after.active, after.custom, after.routines], [before.active, before.custom, before.routines]);
    assert.deepEqual(after.settings, { ...before.settings, lastBackupAt: '2027-01-02T10:30:00.000Z' });
    assert.equal(after.entries.find((entry) => entry.id === 'nuevo').volume, 600);
  });

  test(`${file}: a copy restores the same data on an empty device`, async () => {
    const storage = await load(file), before = everything(storage);
    const backup = JSON.parse(JSON.stringify(storage.exportData()));
    memory.clear();
    const fresh = await open();
    fresh.importData(backup);
    assert.deepEqual(everything(fresh), before);
  });
}
