// HIST-01: corregir un entrenamiento guardado cambia solo ese registro y los totales de su sesión, y nunca deja datos a medias.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readDraft, toDraft } from '../src/history-edit.js';

const FIXTURE = JSON.parse(fs.readFileSync(new URL('./fixtures/storage-v1.7.3.json', import.meta.url), 'utf8'));
const ENTRIES = 'sterk:v1:workout-entries', SESSIONS = 'sterk:v1:completed-sessions';
const memory = new Map(Object.entries(FIXTURE));
let failing = null;
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem(key, value) { if (key === failing) throw new Error('QuotaExceededError simulado'); memory.set(key, String(value)); }, removeItem: (key) => memory.delete(key) };
const { storage } = await import('../src/storage.js');
const reset = () => { failing = null; memory.clear(); Object.entries(FIXTURE).forEach(([key, value]) => memory.set(key, value)); storage.checkData(); };
const contents = () => Object.fromEntries([...memory].sort());
const saved = (key) => JSON.parse(memory.get(key));

test('only the edited entry and the totals its session already stored change', () => {
  reset();
  const before = storage.getEntries(), sessions = saved(SESSIONS);
  const target = before.find((entry) => entry.sessionId === 'session-a' && !entry.sets.some((set) => set.sides));
  storage.updateHistoryEntry(target.id, [{ weight: 40, reps: 5, completed: true }, { weight: 40, reps: 0, completed: true }]);
  const after = storage.getEntries();
  assert.deepEqual(after.filter((entry) => entry.id !== target.id), before.filter((entry) => entry.id !== target.id));
  const edited = after.find((entry) => entry.id === target.id);
  assert.deepEqual([edited.volume, edited.recordedAt, edited.exerciseId], [200, target.recordedAt, target.exerciseId]);
  const session = saved(SESSIONS).find((item) => item.id === 'session-a'), old = sessions.find((item) => item.id === 'session-a');
  assert.equal(session.volume, after.filter((entry) => entry.sessionId === 'session-a').reduce((sum, entry) => sum + entry.volume, 0));
  assert.deepEqual(Object.keys(session), Object.keys(old));
  assert.deepEqual(saved(SESSIONS).filter((item) => item.id !== 'session-a'), sessions.filter((item) => item.id !== 'session-a'));
});

test('a session with the old format does not gain totals, and entries without a session can be edited too', () => {
  reset();
  const sessions = saved(SESSIONS), own = storage.getEntries().find((entry) => entry.sessionId === 'session-b');
  storage.updateHistoryEntry(own.id, [{ weight: 10, reps: 10, completed: true }]);
  assert.deepEqual(saved(SESSIONS), sessions);
  const loose = storage.getEntries().find((entry) => !entry.sessionId);
  storage.updateHistoryEntry(loose.id, [{ weight: 10, reps: 10, completed: true }]);
  assert.equal(storage.getEntries().find((entry) => entry.id === loose.id).volume, 100);
  assert.deepEqual(saved(SESSIONS), sessions);
});

test('removing the only entry removes its session; an unknown entry or one in progress changes nothing', () => {
  reset();
  const own = storage.getEntries().find((entry) => entry.sessionId === 'session-b');
  storage.updateHistoryEntry(own.id, null);
  assert.deepEqual(saved(SESSIONS).map((session) => session.id), ['session-a']);
  const before = contents();
  assert.throws(() => storage.updateHistoryEntry('no-existe', null), /ya no está/);
  assert.throws(() => storage.updateHistoryEntry(undefined, null), /ya no está/);
  const active = storage.getActiveSession().id, current = storage.getEntries().find((entry) => entry.sessionId === active);
  if (current) assert.throws(() => storage.updateHistoryEntry(current.id, null), /en curso/);
  assert.deepEqual(contents(), before);
});

test('a failed write restores both keys, and unreadable sessions block the edit', () => {
  reset();
  const own = storage.getEntries().find((entry) => entry.sessionId === 'session-a');
  failing = SESSIONS;
  assert.throws(() => storage.updateHistoryEntry(own.id, [{ weight: 1, reps: 1, completed: true }]), /Quota/);
  failing = null;
  assert.deepEqual(contents(), Object.fromEntries(Object.entries(FIXTURE).sort()));
  memory.set(SESSIONS, '{roto');
  assert.throws(() => storage.updateHistoryEntry(own.id, null), (error) => error.name === 'StorageReadError');
  assert.deepEqual([memory.get(SESSIONS), memory.get(ENTRIES)], ['{roto', FIXTURE[ENTRIES]]);
});

test('deleting a group whose entries have no identifier does not delete the others without one', () => {
  reset();
  const loose = [{ exercise: 'Bench Press', recordedAt: '2025-01-01T10:00:00.000Z', reps: [5] }, { exercise: 'Lat Pulldown', recordedAt: '2025-02-01T10:00:00.000Z', reps: [5] }];
  memory.set(ENTRIES, JSON.stringify(loose));
  storage.deleteSession('legacy:push:2025-01-01', [undefined]);
  assert.equal(storage.getEntries().length, 2);
});

test('sets survive the trip through the form, with either decimal separator', () => {
  const sets = [{ weight: 62.5, reps: 8, completed: true }, { sides: { left: { weight: 20, reps: 10, completed: true }, right: { weight: 22.5, reps: 9, completed: false } }, completed: false }];
  const drafts = sets.map(toDraft);
  assert.equal(drafts[0][0].weight, '62,5');
  assert.deepEqual(readDraft(drafts).sets, sets);
  drafts[0][0].weight = '65.5'; drafts[0][0].reps = '';
  assert.deepEqual(readDraft(drafts).sets[0], { weight: 65.5, reps: 0, completed: true });
});

test('invalid values are pointed out instead of saved', () => {
  const draft = (weight, reps) => [[{ side: '', weight: '10', reps: '5', completed: true }], [{ side: '', weight, reps, completed: true }]];
  for (const weight of ['-5', 'abc', '1e3', '10,5,5']) assert.deepEqual((({ sets, set, field }) => [sets, set, field])(readDraft(draft(weight, '5'))), [undefined, 1, 'weight']);
  for (const reps of ['5,5', '-1', '1000', 'x']) assert.equal(readDraft(draft('10', reps)).field, 'reps');
});
