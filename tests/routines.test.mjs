// UX-01 e IA-02: reglas de las rutinas y de lo que propone el asistente. Lo que llega del modelo nunca se da por bueno.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EXERCISES } from '../src/data.js';
import { applyChanges, currentRoutine, exerciseDraft, lastDone, nextDay, normalizeRoutine, partialJson, readChanges, readPlan, resolveDays, targetText, usablePlan } from '../src/routines.js';

const catalog = [...DEFAULT_EXERCISES, { id: 'custom-1', name: 'Remo Meadows', muscleGroup: 'back', category: 'pull', custom: true }];
const input = (ejercicios, extra = {}) => ({ motivo: 'm', nombre: 'Fuerza', dias: [{ nombre: 'Día 1 · Empuje', ejercicios }], ...extra });
const item = (ejercicio, extra = {}) => ({ ejercicio, series: 4, reps_min: 6, reps_max: 8, peso_lb: 180, subir_lb: 5, ...extra });
const set = (weight, reps, completed = true) => ({ weight, reps, completed });
const target = { exerciseId: 'bench-press', exercise: 'Bench Press', muscleGroup: 'chest', category: 'push', sets: 3, repsMin: 6, repsMax: 8, weight: 180, step: 5 };

test('a proposal is matched to the catalog and its numbers stay within limits', () => {
  const plan = readPlan(input([item('bench press'), item('REMO meadows (agarre neutro)', { peso_lb: 91 }), item('Bench Press'), item('Ejercicio inventado'), item('Press Z', { grupo_nuevo: 'shoulders' }), item('Squat raro', { grupo_nuevo: 'constructor' })]), catalog);
  const [day] = plan.days;
  assert.equal(day.name, 'Empuje');
  assert.deepEqual(day.exercises.map(({ exercise, status }) => [exercise, status]), [['Bench Press', 'known'], ['Remo Meadows', 'known'], ['Ejercicio inventado', 'unknown'], ['Press Z', 'new'], ['Squat raro', 'unknown']]);
  assert.equal(day.exercises[1].weight, 90);
  assert.equal(day.exercises[3].category, 'push');
  const wild = readPlan(input([item('Bench Press', { series: 900, reps_min: 20, reps_max: 5, peso_lb: -40, subir_lb: 'mucho' })]), catalog).days[0].exercises[0];
  assert.deepEqual([wild.sets, wild.repsMin, wild.repsMax, wild.weight, wild.step], [10, 5, 20, null, null]);
  assert.equal(targetText(plan.days[0].exercises[0]), '4 × 6–8 · 180 lb');
});

test('nonsense from the model is not a plan, and never throws', () => {
  for (const bad of [null, 'texto', [], {}, { dias: 'lunes' }, { dias: [null, 3] }, { dias: [{ nombre: 'a' }] }, input([]), input([null, {}, { ejercicio: 7 }])]) assert.equal(readPlan(bad, catalog), null, JSON.stringify(bad));
  assert.equal(usablePlan(readPlan(input([item('Nada parecido')]), catalog)), false);
  assert.equal(readPlan({ dias: Array.from({ length: 30 }, () => ({ nombre: 'x', ejercicios: [item('Bench Press')] })) }, catalog).days.length, 7);
  for (const bad of [null, {}, { cambios: [{ accion: 'borrar', ejercicio: 'x' }, { accion: 'quitar' }, { accion: 'sustituir', ejercicio: 'x' }] }]) assert.deepEqual(readChanges(bad), []);
});

test('unknown exercises are dropped and each new one is created once', () => {
  const { days } = readPlan({ dias: [{ nombre: 'A', ejercicios: [item('Press Z', { grupo_nuevo: 'shoulders' }), item('Nada')] }, { nombre: 'B', ejercicios: [item('press z', { grupo_nuevo: 'shoulders' })] }, { nombre: 'C', ejercicios: [item('Nada')] }] }, catalog);
  const created = [];
  const resolved = resolveDays(days, (exercise) => { created.push(exercise); return `nuevo-${created.length}`; });
  assert.deepEqual(created, [{ name: 'Press Z', muscleGroup: 'shoulders', category: 'push' }]);
  assert.deepEqual(resolved.map((day) => day.exercises.map((exercise) => exercise.exerciseId)), [['nuevo-1'], ['nuevo-1']]);
  assert.equal('status' in resolved[0].exercises[0], false);
});

test('the routine weight is used to start, and what was really lifted wins afterwards', () => {
  const values = (draft) => draft.sets.map(({ weight, reps, completed }) => [weight, reps, completed]);
  assert.deepEqual(values(exerciseDraft(target)), [[180, 6, false], [180, 6, false], [180, 6, false]]);
  const last = { recordedAt: '2026-12-10T10:00:00.000Z', sets: [set(170, 7), set(170, 6)] };
  // La rutina es posterior a ese registro: vale su peso. Un registro posterior a la rutina: vale el registro.
  assert.deepEqual(values(exerciseDraft(target, last, Date.parse('2026-12-20'))), [[180, 6, false], [180, 6, false], [180, 6, false]]);
  assert.deepEqual(values(exerciseDraft(target, last, Date.parse('2026-12-01'))), [[170, 7, false], [170, 6, false], [170, 6, false]]);
  // Sin peso en la rutina se usa siempre el último conocido.
  assert.deepEqual(values(exerciseDraft({ ...target, weight: null }, last, Infinity))[0], [170, 6, false]);
});

test('the weight goes up only after completing every planned set at the top of the range', () => {
  const after = (sets, extra = {}) => exerciseDraft({ ...target, ...extra }, { recordedAt: '2026-12-10T10:00:00.000Z', sets }, 0);
  const raised = after([set(180, 8), set(180, 9), set(180, 8)]);
  assert.deepEqual([raised.sets[0].weight, raised.sets[0].reps, raised.target.raise], [185, 6, 5]);
  for (const sets of [[set(180, 8), set(180, 8)], [set(180, 8), set(180, 8), set(180, 7)], [set(180, 8), set(180, 8), set(180, 8, false)], [set(0, 8), set(0, 8), set(0, 8)]]) {
    const draft = after(sets);
    assert.equal(draft.target.raise, undefined, JSON.stringify(sets));
    assert.equal(draft.sets[0].weight, sets[0].weight);
  }
  assert.equal(after([set(180, 8), set(180, 8), set(180, 8)], { step: null }).target.raise, undefined);
  // Por lado: los dos lados tienen que completar el rango, y se conserva el registro por lado.
  const sides = (left, right) => ({ sides: { left: set(50, left), right: set(45, right) }, completed: true });
  const both = after([sides(8, 8), sides(8, 8), sides(8, 8)]);
  assert.equal(both.unilateral, true);
  assert.deepEqual([both.sets[0].sides.left.weight, both.sets[0].sides.right.weight, both.sets[0].sides.left.completed], [55, 50, false]);
  assert.equal(after([sides(8, 8), sides(8, 7), sides(8, 8)]).target.raise, undefined);
});

test('the next day follows the last finished one, and the routine in use is the most recent', () => {
  const routine = normalizeRoutine({ id: 'r', name: 'R', updatedAt: '2026-12-01T00:00:00.000Z', days: ['A', 'B', 'C'].map((name) => ({ name, exercises: [target] })) });
  const session = (date, day, id = 'r') => ({ startedAt: `2026-12-${date}T10:00:00.000Z`, plan: { id, day } });
  assert.equal(nextDay(routine, []), 0);
  assert.equal(nextDay(routine, [session('10', 1), session('08', 0), { startedAt: '2026-12-20T10:00:00.000Z' }]), 2);
  assert.equal(nextDay(routine, [session('10', 2)]), 0);
  // Si la rutina se acorta, el día guardado puede ya no existir.
  assert.equal(nextDay({ ...routine, days: routine.days.slice(0, 1) }, [session('10', 2)]), 0);
  assert.equal(nextDay(routine, [session('10', 'x')]), 0);
  assert.equal(lastDone(routine, 1, [session('10', 1), session('12', 0)]), '2026-12-10T10:00:00.000Z');
  const other = { ...routine, id: 's', updatedAt: '2026-12-05T00:00:00.000Z' };
  assert.equal(currentRoutine([routine, other], []).id, 's');
  assert.equal(currentRoutine([routine, other], [session('09', 0)]).id, 'r');
  assert.equal(currentRoutine([], []), null);
});

const draft = (name, sets, extra = {}) => { const { id, muscleGroup, category } = DEFAULT_EXERCISES.find((exercise) => exercise.name === name); return { exerciseId: id, exercise: name, muscleGroup, category, unilateral: false, sets, status: 'pending', entryId: null, ...extra }; };
const live = () => ({ id: 's', exerciseIndex: 1, exercises: [
  draft('Bench Press', [set(185, 8), set(185, 8)], { status: 'registered', entryId: 'e1' }),
  draft('Shoulder Press', [set(95, 8), set(95, 8, false), set(95, 8, false)]),
  draft('Lateral Raise', [set(20, 12, false), set(20, 12, false), set(20, 12, false)]),
  draft('Triceps Pushdown', [set(50, 10, false)], { status: 'skipped' }),
] });
const change = (accion, ejercicio, extra = {}) => ({ accion, ejercicio, ...extra });
const apply = (changes, session = live(), options = {}) => applyChanges(session, readChanges({ cambios: changes }), { catalog, ...options });

test('changes never touch what is already marked, registered or skipped', () => {
  const session = live(), before = JSON.stringify(session);
  const { items, changed, session: result } = apply([change('quitar', 'Bench Press'), change('sustituir', 'Shoulder Press', { por: 'Arnold Press' }), change('ajustar', 'Triceps Pushdown', { series: 5 }), change('ajustar', 'Bench Press', { peso_lb: 100 }), change('quitar', 'Barbell Squat'), change('anadir', 'Lateral Raise'), change('anadir', 'Cosa rara')], session);
  assert.equal(changed, false);
  assert.deepEqual(items.map((entry) => entry.problem), ['Ya tiene series marcadas.', 'Ya tiene series marcadas.', 'Está omitido.', 'Sus series ya están marcadas.', 'No está en el entrenamiento.', 'Ya está en el entrenamiento.', 'No está en tu catálogo.']);
  assert.equal(JSON.stringify(session), before);
  assert.equal(JSON.stringify(result), before);
});

test('adjusting keeps the marked sets and changes only the rest', () => {
  const { session, items } = apply([change('ajustar', 'Shoulder Press', { series: 2, reps_min: 10, reps_max: 12, peso_lb: 80 })]);
  assert.deepEqual(session.exercises[1].sets, [set(95, 8), set(80, 10, false)]);
  assert.deepEqual(session.exercises[1].target, { sets: 2, repsMin: 10, repsMax: 12 });
  assert.equal(items[0].detail, '2 × 10–12 · 80 lb');
  // Menos series que las ya hechas: no se borra ninguna hecha.
  assert.deepEqual(apply([change('ajustar', 'Bench Press', { series: 1 })]).items[0].problem, 'Sus series ya están marcadas.');
  // Una serie más en un ejercicio registrado lo vuelve a dejar pendiente y conserva su registro.
  const more = apply([change('ajustar', 'Bench Press', { series: 3 })]).session.exercises[0];
  assert.deepEqual([more.status, more.entryId, more.sets.length, more.sets[2].completed], ['pending', 'e1', 3, false]);
});

test('replacing, removing and adding keep the place in the workout', () => {
  const lastEntry = (id) => (id === 'arnold-press' ? { recordedAt: '2026-12-01T00:00:00.000Z', sets: [set(35, 12)] } : null);
  const { session, items } = apply([change('sustituir', 'Lateral Raise', { por: 'Arnold Press' }), change('quitar', 'Triceps Pushdown'), change('anadir', 'Face Pull', { series: 2, reps_min: 12, reps_max: 15 })], live(), { lastEntry });
  assert.deepEqual(session.exercises.map((exercise) => exercise.exercise), ['Bench Press', 'Shoulder Press', 'Arnold Press', 'Face Pull']);
  assert.equal(session.exerciseIndex, 1);
  // Hereda series y repeticiones del sustituido, y el peso de la última vez que se hizo el nuevo.
  assert.deepEqual(session.exercises[2].sets.map(({ weight, reps }) => [weight, reps]), [[35, 12], [35, 12], [35, 12]]);
  assert.equal(items[0].title, 'Cambiar Lateral Raise por Arnold Press');
  const current = apply([change('quitar', 'Lateral Raise')], { ...live(), exerciseIndex: 2 }).session;
  assert.equal(current.exerciseIndex, 2);
  assert.equal(apply([change('anadir', 'Bench Press')], { id: 's', exerciseIndex: 0, exercises: [] }).session.exercises.length, 1);
});

test('a half-received proposal can be drawn, and only its complete part', () => {
  const full = JSON.stringify(input([item('Bench Press'), item('Shoulder "raro" \\ Press')]));
  assert.deepEqual(partialJson(full), JSON.parse(full));
  let last = 0;
  for (let length = 1; length <= full.length; length += 1) {
    const partial = partialJson(full.slice(0, length));
    const count = readPlan(partial, catalog)?.days[0].exercises.length || 0;
    assert(count >= last, `retrocede en ${length}`);
    last = Math.max(last, count);
  }
  assert.equal(last, 2);
  for (const broken of ['', 'hola', '{"a"', '}{']) assert.doesNotThrow(() => partialJson(broken));
});

test('a stored routine is completed with safe values, and an unreadable one is reported', () => {
  const routine = normalizeRoutine({ id: 'r', days: [{ exercises: [{ exerciseId: 'x', exercise: 'X', futuro: 1 }] }], otro: true });
  assert.deepEqual(routine, { id: 'r', otro: true, name: 'Rutina', days: [{ name: 'Día 1', exercises: [{ exerciseId: 'x', exercise: 'X', futuro: 1, sets: 3, repsMin: 12, repsMax: 12, weight: null, step: null }] }] });
  for (const bad of [null, {}, { id: 'r' }, { id: 'r', days: [] }, { id: 'r', days: [{}] }, { id: '', days: [{ exercises: [] }] }, { id: 'r', days: [{ exercises: [{ exercise: 'sin id' }] }] }]) assert.throws(() => normalizeRoutine(bad), TypeError);
});
