// QA-03 y DATA-01/02/03 con las rutinas: los datos de 1.14.0 se conservan, y una copia que no conoce las rutinas no las borra.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Escrito por el código de 1.14.0 con datos sintéticos: series por lado, un ejercicio archivado, sesión en curso, perfil y chat.
const FIXTURE = JSON.parse(fs.readFileSync(new URL('./fixtures/storage-v1.14.0.json', import.meta.url), 'utf8'));
const ROUTINES = 'sterk:v1:routines';
const memory = new Map(Object.entries(FIXTURE));
let failing = null;
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem(key, value) { if (key === failing) throw new Error('QuotaExceededError simulado'); memory.set(key, String(value)); }, removeItem: (key) => memory.delete(key) };
const { storage } = await import('../src/storage.js');
const reset = () => { failing = null; memory.clear(); Object.entries(FIXTURE).forEach(([key, value]) => memory.set(key, value)); storage.checkData(); };
const contents = () => Object.fromEntries([...memory].sort());
const routine = (id = 'r1') => ({ id, name: 'Rutina de prueba', createdAt: '2026-12-24T10:00:00.000Z', updatedAt: '2026-12-24T10:00:00.000Z', days: [{ name: 'Empuje', exercises: [{ exerciseId: 'custom-b', exercise: 'Archivado de prueba', muscleGroup: 'chest', category: 'push', sets: 3, repsMin: 8, repsMax: 10, weight: 45, step: 2.5, since: '2026-12-24T10:00:00.000Z' }] }] });
const clone = (value) => JSON.parse(JSON.stringify(value));

test('QA-03: opening the app over 1.14.0 data changes nothing and reads everything', () => {
  reset();
  assert.deepEqual(storage.checkData(), []);
  assert.deepEqual(storage.getRoutines(), []);
  assert.deepEqual(clone(storage.getEntries()), JSON.parse(FIXTURE['sterk:v1:workout-entries']));
  assert.deepEqual(storage.getCompletedSessions(), JSON.parse(FIXTURE['sterk:v1:completed-sessions']));
  assert.deepEqual(storage.getActiveSession(), JSON.parse(FIXTURE['sterk:v1:active-session']));
  assert.deepEqual(storage.getSettings().assistantProfile, { goal: 'strength', days: 4, notes: 'Dato de prueba' });
  assert.equal(storage.getAssistantCode(), 'codigo-de-prueba-local');
  assert.equal(storage.getAssistantChat()[0].reply, 'Espalda.');
  assert.deepEqual(contents(), FIXTURE);
});

test('QA-03: saving a routine only adds its own key', () => {
  reset();
  storage.saveRoutine(routine());
  storage.saveRoutine(routine('r2'));
  storage.saveRoutine({ ...routine(), name: 'Otro nombre' });
  assert.deepEqual(storage.getRoutines().map(({ id, name }) => [id, name]), [['r1', 'Otro nombre'], ['r2', 'Rutina de prueba']]);
  storage.deleteRoutine('r2');
  const { [ROUTINES]: saved, ...rest } = contents();
  assert.deepEqual(rest, FIXTURE);
  assert.equal(JSON.parse(saved).length, 1);
});

test('a backup carries the routines, and an older one without them keeps the current ones', () => {
  reset();
  const old = clone(storage.exportData());
  delete old.routines;
  storage.saveRoutine(routine());
  const backup = clone(storage.exportData());
  assert.equal(backup.version, 4);
  assert.deepEqual(backup.routines, storage.getRoutines());

  storage.importData(old);
  assert.equal(storage.getRoutines().length, 1);
  storage.deleteRoutine('r1');
  storage.importData(backup);
  assert.deepEqual(storage.getRoutines(), backup.routines);
  // Una copia que sí las conoce y no tiene ninguna deja la lista vacía, como el resto de los datos.
  storage.importData({ ...backup, routines: [] });
  assert.deepEqual(storage.getRoutines(), []);
});

test('DATA-01: a backup with a damaged routine is rejected without writing anything', () => {
  reset();
  storage.saveRoutine(routine());
  const before = contents(), backup = clone(storage.exportData());
  for (const routines of ['texto', [null], [{ id: 'x' }], [{ ...routine(), days: [] }], [{ ...routine(), updatedAt: 'ayer' }], [{ ...routine(), days: [{ exercises: [{}] }] }]]) {
    assert.throws(() => storage.importData({ ...backup, entries: [], routines }), /respaldo está dañado \(rutinas/);
    assert.deepEqual(contents(), before);
  }
});

test('DATA-02: an unreadable list of routines is kept, reported and never overwritten', () => {
  for (const broken of ['{roto', '{}', '[{"id":"r"}]', '[null]']) {
    reset();
    memory.set(ROUTINES, broken);
    assert.deepEqual(storage.checkData().map((problem) => problem.label), ['rutinas']);
    assert.deepEqual(storage.getRoutines(), []);
    assert.throws(() => storage.saveRoutine(routine()), { name: 'StorageReadError' });
    assert.throws(() => storage.deleteRoutine('r'), { name: 'StorageReadError' });
    assert.throws(() => storage.clearAll(), { name: 'StorageReadError' });
    assert.equal(memory.get(ROUTINES), broken);
    assert.equal(storage.exportData().unreadableData[ROUTINES], broken);
    // El resto de la app sigue guardando.
    assert.doesNotThrow(() => storage.saveSettings({ algo: 1 }));
  }
});

test('DATA-02: if the routine does not fit, the previous ones stay as they were', () => {
  reset();
  storage.saveRoutine(routine());
  const before = contents();
  failing = ROUTINES;
  assert.throws(() => storage.saveRoutine(routine('r2')), /QuotaExceeded/);
  failing = null;
  assert.deepEqual(contents(), before);
});

test('DATA-03: restoring an automatic copy from before routines does not delete them', () => {
  reset();
  const raw = storage.readRawData();
  assert.equal(ROUTINES in raw, false);
  storage.saveRoutine(routine());
  storage.saveSettings({ assistantProfile: { days: 2 } });
  storage.restoreRawData(raw);
  assert.equal(storage.getSettings().assistantProfile.days, 4);
  assert.equal(storage.getRoutines().length, 1);
  // Una copia con rutinas las devuelve tal como estaban.
  const withRoutines = storage.readRawData();
  storage.saveRoutine(routine('r2'));
  storage.restoreRawData(withRoutines);
  assert.deepEqual(storage.getRoutines().map(({ id }) => id), ['r1']);
  assert.throws(() => storage.restoreRawData({ ...withRoutines, [ROUTINES]: '[{"id":"r"}]' }), /dañada/);
});

test('erasing all data also erases routines and everything of the assistant', () => {
  reset();
  storage.saveRoutine(routine());
  storage.saveAssistantHistory([{ id: '1', turns: storage.getAssistantChat() }]);
  storage.addAssistantUsage('2026-12', 1);
  storage.clearAll();
  assert.deepEqual(contents(), {});
});
