// LOAD-02: los pesos se guardan en libras y se ven en la unidad elegida.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fromPounds, raiseWeight, sameWeight, setWeightUnit, shownStep, startingWeight, toPounds, weightUnit } from '../src/units.js';
import { formatWeight, loadText, volumeText, weightText } from '../src/format.js';
import { neighborText, scrubWeight, weightAt } from '../src/weight-control.js';
import { readDraft, toDraft } from '../src/history-edit.js';
import { openWeightPicker } from '../src/weight-picker.js';
import { compareEntry } from '../src/progress.js';
import { comparisonList, homeDashboard, progressDashboard, settingsDashboard } from '../src/dashboard.js';
import { applyChanges, exerciseDraft, normalizeRoutine, readChanges, readPlan, targetText } from '../src/routines.js';
import { trainingSummary } from '../src/training-summary.js';
import { readProposal } from '../src/assistant-cards.js';
import { DEFAULT_EXERCISES } from '../src/data.js';

beforeEach(() => setWeightUnit('lb'));
const kilos = () => setWeightUnit('kg');
const done = (weight, reps) => ({ weight, reps, completed: true });
const entry = (sets, recordedAt = '2026-12-20T10:00:00.000Z', extra = {}) => ({ exerciseId: 'bench-press', exercise: 'Bench Press', muscleGroup: 'chest', category: 'push', recordedAt, sets, volume: sets.reduce((sum, set) => sum + set.weight * set.reps, 0), ...extra });

test('every weight survives the trip in both directions', () => {
  kilos();
  for (let step = 0; step <= 3600; step += 1) assert.equal(fromPounds(toPounds(step / 4)), step / 4);
  for (let step = 0; step <= 8000; step += 1) assert.equal(toPounds(fromPounds(step / 4)), step / 4);
  assert.equal(fromPounds(toPounds(61.3)), 61.3);
  setWeightUnit('lb');
  assert.deepEqual([toPounds(47.125), fromPounds(47.125)], [47.125, 47.125]);
});

test('an unknown or missing preference means pounds', () => {
  for (const value of [undefined, null, 'stone', 'toString', 5]) { kilos(); setWeightUnit(value); assert.equal(weightUnit(), 'lb'); }
});

test('what was written is shown complete and what was converted, rounded', () => {
  assert.deepEqual([formatWeight(47.125), weightText(135), loadText(135, 8), volumeText(3200)], ['47,125', '135 lb', '135 × 8', '3.200 lb']);
  assert.deepEqual([formatWeight(toPounds(60, 'kg')), volumeText(toPounds(60, 'kg') * 10)], ['132,28', '1.323 lb']);
  kilos();
  assert.deepEqual([weightText(135), loadText(135, 8), loadText(25, 6, true), volumeText(3200)], ['61,23 kg', '61,23 × 8', '+11,34 × 6', '1.451 kg']);
  assert.deepEqual([weightText(toPounds(62.5)), volumeText(toPounds(62.5) * 7)], ['62,5 kg', '437,5 kg']);
});

test('sliding a converted weight goes to the next round one, and a written one keeps its offset', () => {
  kilos();
  const start = fromPounds(135);
  assert.deepEqual([-2, -1, 0, 1, 2].map((steps) => neighborText(start, steps)), ['57,5', '60', '61,23', '62,5', '65']);
  assert.equal(weightAt(61, 1), 63.5);
  // Volver al punto de partida en el mismo gesto recupera el peso exacto.
  assert.equal(toPounds(scrubWeight(start, 0)), 135);
  assert.deepEqual([scrubWeight(fromPounds(2.5), -20), scrubWeight(fromPounds(2.5), -500), neighborText(fromPounds(2.5), -2)], [0, 0, '']);
});

test('correcting a set does not alter the weights that are left as they were', () => {
  kilos();
  const drafts = [done(135, 8), done(toPounds(60), 8)].map(toDraft);
  assert.deepEqual(drafts.map(([part]) => part.weight), ['61,23', '60']);
  drafts[0][0].reps = '9';
  assert.deepEqual(readDraft(drafts).sets, [done(135, 9), done(toPounds(60), 8)]);
  drafts[0][0].weight = '62,5';
  assert.deepEqual(readDraft(drafts).sets[0], done(toPounds(62.5), 9));
  // Un borrador empezado en kilos y sin tocar no depende de la unidad.
  assert.deepEqual(readDraft([toDraft(done(135, 8))]).sets, [done(135, 8)]);
});

test('writing a weight by hand uses the chosen unit', () => {
  const typeWeight = (pounds, text) => {
    const input = { value: '', focus() {}, select() {} }, form = {}, cancel = {}, saved = [];
    const dialog = { setAttribute() {}, addEventListener() {}, showModal() {}, close() {}, remove() {}, prepend() {}, querySelector: (selector) => ({ input, form, '[data-cancel]': cancel })[selector] || {}, set innerHTML(html) { this.html = html; input.value = /value="([^"]*)"/.exec(html)[1]; }, classList: { add() {}, remove() {} }, style: {} };
    Object.assign(globalThis, { document: { activeElement: null, createElement: () => dialog, body: { append() {} } }, MutationObserver: class { observe() {} } });
    openWeightPicker(pounds, (value) => saved.push(value));
    if (text !== undefined) input.value = text;
    form.onsubmit({ preventDefault() {} });
    delete globalThis.document; delete globalThis.MutationObserver;
    return [dialog.html.match(/Peso en \w+/)[0], saved[0]];
  };
  assert.deepEqual(typeWeight(135, '140'), ['Peso en libras', 140]);
  kilos();
  assert.deepEqual(typeWeight(135), ['Peso en kilogramos', 135]);
  assert.deepEqual(typeWeight(135, '62.5'), ['Peso en kilogramos', toPounds(62.5)]);
});

test('a routine raises by a step that exists in the chosen unit', () => {
  const item = { exerciseId: 'bench-press', exercise: 'Bench Press', sets: 1, repsMin: 6, repsMax: 8, weight: null, step: 5 };
  const next = (pounds, extra = {}) => exerciseDraft({ ...item, ...extra }, entry([done(pounds, 8)])).sets[0].weight;
  assert.equal(next(135), 140);
  kilos();
  assert.equal(shownStep(5), 2.5);
  assert.equal(fromPounds(next(toPounds(60))), 62.5);
  assert.equal(next(toPounds(60)), toPounds(62.5));
  assert.equal(fromPounds(next(135)), 63.75);
  assert.equal(fromPounds(raiseWeight(135, toPounds(0.5))), 61.73);
  assert.equal(fromPounds(startingWeight()), 10);
  setWeightUnit('lb');
  assert.equal(next(135, { step: toPounds(2.5, 'kg') }), 140);
  assert.equal(startingWeight(), 25);
});

test('a routine keeps the exact weight and step that were written', () => {
  const [weight, step] = [toPounds(60, 'kg'), toPounds(1.25, 'kg')];
  const saved = normalizeRoutine({ id: 'r', days: [{ exercises: [{ exerciseId: 'x', exercise: 'X', weight, step }] }] }).days[0].exercises[0];
  assert.deepEqual([saved.weight, saved.step], [weight, step]);
  kilos();
  assert.equal(targetText({ ...saved, sets: 4, repsMin: 6, repsMax: 8 }), '4 × 6–8 · 60 kg');
});

test('after changing the unit, the same weight written again is not an improvement', () => {
  kilos();
  const before = [entry([done(135, 8)], '2026-12-10T10:00:00.000Z')];
  assert(sameWeight(135, toPounds(61.23)));
  assert.equal(compareEntry(entry([done(toPounds(61.23), 8)]), before).status, 'same');
  const more = compareEntry(entry([done(toPounds(62.5), 8)]), [entry([done(toPounds(60), 8)], '2026-12-10T10:00:00.000Z')]);
  assert.equal(more.status, 'up');
  assert.match(comparisonList([more]), /62,5 × 8 · antes 60 × 8.*\+2,5 kg/s);
  const body = (pounds, reps, date) => entry([done(pounds, reps)], date, { exerciseId: 'pull-up', exercise: 'Pull-Up' });
  assert.equal(compareEntry(body(toPounds(11.34), 6), [body(25, 6, '2026-12-10T10:00:00.000Z')]).status, 'same');
});

test('Home, Progress and Settings speak only the chosen unit', () => {
  const session = (id, date, sets) => ({ id, label: 'Push', startedAt: date, entries: [entry(sets, date)], exerciseCount: 1, setCount: sets.length, volume: sets.reduce((sum, set) => sum + set.weight * set.reps, 0) });
  const recent = (days) => new Date(Date.now() - days * 864e5).toISOString();
  const sessions = [session('b', recent(1), [done(toPounds(60, 'kg'), 8)]), session('a', recent(5), [done(135, 6)])];
  const screens = () => [homeDashboard(sessions, '', 3), progressDashboard(sessions, {}), progressDashboard(sessions, { progressMetric: 'volume' }), settingsDashboard(sessions, 0)];
  const units = (html, unit) => (html.replace(/\([a-z]+\)|data-weight-unit="\w+"/g, '').match(new RegExp(`\\b${unit}\\b`, 'g')) || []).length;
  const [home, performance, volume, settings] = screens();
  assert.deepEqual([home, performance, volume].map((html) => [units(html, 'lb') > 0, units(html, 'kg')]), [[true, 0], [true, 0], [true, 0]]);
  assert.match(settings, /data-weight-unit="lb" aria-pressed="true">Libras \(lb\).*data-weight-unit="kg" aria-pressed="false">Kilogramos \(kg\)/s);
  kilos();
  const [homeKg, performanceKg, volumeKg, settingsKg] = screens();
  assert.deepEqual([homeKg, performanceKg, volumeKg].map((html) => [units(html, 'kg') > 0, units(html, 'lb')]), [[true, 0], [true, 0], [true, 0]]);
  assert.match(performanceKg, /data-chart-value data-roll>76<\/span> <small>kg/);
  assert.match(volumeKg, /data-chart-value data-roll>480<\/span> <small>kg/);
  assert.match(settingsKg, /data-weight-unit="kg" aria-pressed="true"/);
});

test('the summary for the assistant is in the chosen unit and says which one', () => {
  const session = { id: 'a', label: 'Push', startedAt: '2026-12-20T10:00:00.000Z', entries: [entry([done(toPounds(60, 'kg'), 8)])] };
  const summary = () => trainingSummary({ sessions: [session], catalog: DEFAULT_EXERCISES, profile: {}, now: new Date('2026-12-21T10:00:00.000Z') });
  assert.doesNotMatch(summary(), /Unidad|\bkg\b/);
  assert.match(summary(), /, 1\.058 lb de volumen/);
  kilos();
  assert.match(summary(), /Unidad de todos los pesos: kilogramos \(kg\)/);
  assert.match(summary(), /Bench Press 60×8/);
  assert.match(summary(), /, 480 kg de volumen/);
  assert.doesNotMatch(summary(), /\blb\b/);
});

test('a proposal is read in the unit of its question, and a weight in the other unit is dropped, never guessed', () => {
  const plan = (item, unit) => readPlan({ dias: [{ nombre: 'A', ejercicios: [{ ejercicio: 'Bench Press', series: 3, reps_min: 6, reps_max: 8, ...item }] }] }, DEFAULT_EXERCISES, unit).days[0].exercises[0];
  assert.deepEqual([plan({ peso_kg: 60, subir_kg: 2.5 }, 'kg')].map((item) => [item.weight, item.step]), [[toPounds(60, 'kg'), toPounds(2.5, 'kg')]]);
  assert.deepEqual([plan({ peso_lb: 60, subir_lb: 5 }, 'kg')].map((item) => [item.weight, item.step]), [[null, null]]);
  assert.equal(plan({ peso_kg: 60 }).weight, null);
  assert.equal(plan({ peso_lb: 91 }).weight, 90);
  const changes = readChanges({ cambios: [{ accion: 'ajustar', ejercicio: 'Bench Press', peso_kg: 40 }] });
  const session = { exercises: [{ exerciseId: 'bench-press', exercise: 'Bench Press', status: 'pending', sets: [{ weight: 100, reps: 8, completed: false }] }] };
  assert.equal(applyChanges(session, changes, { catalog: DEFAULT_EXERCISES, unit: 'kg' }).session.exercises[0].sets[0].weight, toPounds(40, 'kg'));
  // Una tarjeta anterior a 1.19.0 no dice su unidad: era en libras, también si ahora se usan kilos.
  kilos();
  const old = readProposal({ name: 'proponer_plan', input: { dias: [{ nombre: 'A', ejercicios: [{ ejercicio: 'Bench Press', series: 3, reps_min: 6, reps_max: 8, peso_lb: 135 }] }] } }, DEFAULT_EXERCISES);
  assert.equal(old.plan.days[0].exercises[0].weight, 135);
  assert.match(targetText(old.plan.days[0].exercises[0]), /61,23 kg/);
});

// QA-03: cambiar de unidad sobre los datos de cada versión anterior.
const memory = new Map();
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => { memory.set(key, String(value)); }, removeItem: (key) => { memory.delete(key); }, key: (index) => [...memory.keys()][index] ?? null, get length() { return memory.size; } };
const folder = new URL('./fixtures/', import.meta.url);
for (const file of fs.readdirSync(folder).filter((name) => name.startsWith('storage-') && name.endsWith('.json'))) {
  test(`${file}: choosing kilograms and going back changes nothing but the preference`, async () => {
    memory.clear();
    Object.entries(JSON.parse(fs.readFileSync(new URL(file, folder), 'utf8'))).forEach(([key, value]) => memory.set(key, value));
    const { storage } = await import(`../src/storage.js?units=${file}`);
    storage.checkData();
    const data = () => Object.fromEntries([...memory].filter(([key]) => key !== 'sterk:v1:settings').sort());
    const before = data(), settings = storage.getSettings();
    assert.equal(settings.weightUnit, undefined);
    storage.saveSettings({ weightUnit: 'kg' });
    kilos();
    // Corregir sin tocar los pesos deja cada registro idéntico, también visto en kilos.
    for (const item of storage.getEntries().filter((one) => one.id)) assert.deepEqual(readDraft(item.sets.map(toDraft)).sets, item.sets);
    const backup = JSON.parse(JSON.stringify(storage.exportData()));
    assert.equal(backup.settings.weightUnit, 'kg');
    assert.deepEqual(data(), before);
    storage.importData(backup);
    assert.equal(storage.getSettings().weightUnit, 'kg');
    storage.saveSettings({ weightUnit: 'lb' });
    assert.deepEqual(storage.getSettings(), { ...settings, weightUnit: 'lb' });
    assert.deepEqual(JSON.parse(JSON.stringify(storage.getEntries())), backup.entries);
  });
}
