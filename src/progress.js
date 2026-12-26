import { SIDES, countsPart, countsSet } from './sets.js';
import { isBodyweight } from './data.js';
import { sameWeight } from './units.js';

export function inPeriod(sessions, days, now = new Date()) {
  if (days === 'all') return sessions;
  const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - Number(days) + 1);
  return sessions.filter((session) => { const date = new Date(session.startedAt); return date >= start && date <= now; });
}
export function overview(sessions) {
  let sets = 0;
  const dates = new Set();
  for (const session of sessions) {
    const date = new Date(session.startedAt);
    if (Number.isFinite(+date)) dates.add(`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`);
    for (const entry of session.entries) sets += entry.sets.filter(countsSet).length;
  }
  return { sessions: sessions.length, sets, days: dates.size };
}
export function exerciseOptions(sessions) {
  const options = new Map();
  for (const session of sessions) for (const entry of session.entries) {
    if (entry.sets.some(countsSet)) options.set(entry.exerciseId, entry.exercise);
  }
  return [...options].map(([id, name]) => ({ id, name }));
}
export function availableSides(sessions, exerciseId) {
  const result = new Set();
  for (const session of sessions) for (const entry of session.entries.filter((entry) => entry.exerciseId === exerciseId)) {
    for (const set of entry.sets) {
      if (set.sides) { for (const side of SIDES) if (countsPart(set.sides[side])) result.add(side); }
      else if (countsPart(set)) result.add('both');
    }
  }
  return ['both', 'left', 'right'].filter((side) => result.has(side));
}

export function estimatedOneRepMax(weight, reps) {
  const load = Math.max(0, Number(weight) || 0);
  const repetitions = Math.max(0, Number(reps) || 0);
  if (!load || !repetitions) return 0;
  return repetitions === 1 ? load : load * (1 + repetitions / 30);
}

// One observation per session and registration type. Bilateral and sided records never mix.
export function exerciseSeries(sessions, exerciseId, side = 'both') {
  return sessions.flatMap((session) => {
    const candidates = session.entries.filter((entry) => entry.exerciseId === exerciseId).flatMap((entry) => entry.sets.flatMap((set) => {
      const part = side === 'both' ? (!set.sides ? set : null) : set.sides?.[side];
      return countsPart(part) ? [part] : [];
    }));
    if (!candidates.length) return [];
    const best = [...candidates].sort((a, b) => estimatedOneRepMax(b.weight, b.reps) - estimatedOneRepMax(a.weight, a.reps) || b.weight - a.weight)[0];
    const heaviest = [...candidates].sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
    const mostReps = [...candidates].sort((a, b) => b.reps - a.reps || b.weight - a.weight)[0];
    return [{
      date: session.startedAt,
      sessionId: session.id,
      weight: best.weight,
      reps: best.reps,
      estimatedOneRepMax: estimatedOneRepMax(best.weight, best.reps),
      maxWeight: heaviest.weight,
      maxWeightReps: heaviest.reps,
      maxReps: mostReps.reps,
      maxRepsWeight: mostReps.weight,
      volume: candidates.reduce((sum, part) => sum + part.weight * part.reps, 0),
      totalReps: candidates.reduce((sum, part) => sum + part.reps, 0),
      setCount: candidates.length,
    }];
  }).sort((a, b) => new Date(a.date) - new Date(b.date));
}

export function personalRecords(points) {
  if (!points.length) return null;
  const highest = (field) => [...points].sort((a, b) => b[field] - a[field])[0];
  return {
    performance: highest('estimatedOneRepMax'),
    weight: highest('maxWeight'),
    reps: highest('maxReps'),
    volume: highest('volume'),
  };
}

// MET-03: un entrenamiento se compara ejercicio a ejercicio con la última vez que se hizo cada uno, por su mejor serie.
// Hacer más ejercicios sube el volumen total sin que ninguno haya mejorado, así que el total no sirve para decidirlo.
const countedSets = (sets, side) => sets.map((set) => (side === 'both' ? (set.sides ? null : set) : set.sides?.[side])).filter(countsPart);
const bestSets = (sets) => {
  const found = {};
  for (const side of ['both', ...SIDES]) {
    const counted = countedSets(sets, side);
    if (counted.length) found[side] = counted.sort((a, b) => estimatedOneRepMax(b.weight, b.reps) - estimatedOneRepMax(a.weight, a.reps) || b.weight - a.weight || b.reps - a.reps)[0];
  }
  return found;
};
const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
const SIMILAR = 0.01; // un cambio menor del 1 % en la estimación no dice nada

// LOAD-01: con el peso del cuerpo no se sabe cuánto se levantó, así que no se estima. Mejora quien iguala todo lo anterior y además
// hace algo que ninguna serie anterior alcanzaba en peso y repeticiones; si se gana en una cosa y se pierde en otra, no se decide.
function compareLoads(today, earlier) {
  const heavier = (a, b) => a.weight > b.weight && !sameWeight(a.weight, b.weight);
  const reached = (sets, one) => sets.some((set) => !heavier(one, set) && set.reps >= one.reps);
  const heaviest = (sets) => [...sets].sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
  const gained = today.filter((set) => !reached(earlier, set)), lost = earlier.filter((set) => !reached(today, set));
  if (!gained.length && !lost.length) return { status: 'same', now: heaviest(today), before: heaviest(earlier), change: { unit: 'reps', value: 0 } };
  if (gained.length && lost.length) return { status: 'mixed', now: heaviest(gained), before: heaviest(lost), change: { unit: 'load', value: 0 } };
  const key = heaviest(gained.length ? gained : lost), others = gained.length ? earlier : today;
  const same = others.filter((set) => sameWeight(set.weight, key.weight)), other = heaviest(same.length ? same : others);
  const [now, before] = gained.length ? [key, other] : [other, key];
  const change = heavier(key, other) ? { unit: 'lb', value: now.weight - before.weight } : { unit: 'reps', value: now.reps - before.reps };
  return { status: gained.length ? 'up' : 'down', now, before, change };
}

// `status`: "first" (no hay con qué comparar), "up", "same", "down" o "mixed" (más en una cosa y menos en otra).
// `change` dice en qué cambió: repeticiones, peso (en libras, como se guarda) o porcentaje estimado.
export function compareEntry(entry, earlier) {
  const now = bestSets(entry.sets), base = { exerciseId: entry.exerciseId, exercise: entry.exercise, bodyweight: isBodyweight(entry) };
  if (!Object.keys(now).length) return null;
  // Solo vale una vez anterior registrada igual: sin lados con sin lados, y cada lado con el suyo.
  const previous = earlier.filter((item) => item.exerciseId === entry.exerciseId).sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))
    .map((item) => ({ date: item.recordedAt, sets: item.sets, best: bestSets(item.sets) })).find(({ best }) => Object.keys(now).some((side) => best[side]));
  if (!previous) return { ...base, status: 'first', now: Object.entries(now), before: [], change: null, date: null };
  const sides = Object.keys(now).filter((side) => previous.best[side]);
  const pairs = sides.map((side) => [now[side], previous.best[side]]);
  const weight = sum(pairs, ([a, b]) => a.weight - b.weight), reps = sum(pairs, ([a, b]) => a.reps - b.reps);
  if (base.bodyweight || pairs.some(([a, b]) => !a.weight || !b.weight)) {
    const results = sides.map((side) => compareLoads(countedSets(entry.sets, side), countedSets(previous.sets, side)));
    const changed = results.filter((result) => result.status !== 'same'), statuses = new Set(changed.map((result) => result.status));
    const main = changed[0] || results[0];
    return { ...base, status: statuses.size > 1 ? 'mixed' : main.status, now: sides.map((side, index) => [side, results[index].now]), before: sides.map((side, index) => [side, results[index].before]), change: statuses.size > 1 ? { unit: 'load', value: 0 } : main.change, date: previous.date };
  }
  const estimate = (index) => sum(pairs, (pair) => estimatedOneRepMax(pair[index].weight, pair[index].reps));
  const percent = estimate(0) / estimate(1) - 1;
  let score, change;
  if (pairs.every(([a, b]) => sameWeight(a.weight, b.weight))) { score = reps; change = { unit: 'reps', value: reps }; }
  else if (pairs.every(([a, b]) => a.reps === b.reps)) { score = sameWeight(weight, 0) ? 0 : weight; change = { unit: 'lb', value: score }; }
  else { score = Math.abs(percent) < SIMILAR ? 0 : percent; change = { unit: '%', value: percent * 100 }; }
  return { ...base, status: score > 0 ? 'up' : score < 0 ? 'down' : 'same', now: sides.map((side) => [side, now[side]]), before: sides.map((side) => [side, previous.best[side]]), change, date: previous.date };
}
export const compareEntries = (entries, earlier) => entries.map((entry) => compareEntry(entry, earlier)).filter(Boolean);

// Volumen de los ejercicios que están en los dos entrenamientos, o null si no comparten ninguno.
export function sharedVolume(entries, previousEntries) {
  const ids = new Set(previousEntries.filter((entry) => entry.sets.some(countsSet)).map((entry) => entry.exerciseId));
  const shared = new Set(entries.filter((entry) => ids.has(entry.exerciseId) && entry.sets.some(countsSet)).map((entry) => entry.exerciseId));
  const total = (list) => sum(list.filter((entry) => shared.has(entry.exerciseId)), (entry) => entry.volume);
  return shared.size ? { exercises: shared.size, now: total(entries), before: total(previousEntries) } : null;
}

// UX-03: los ejercicios más registrados en los últimos 90 días, para no buscarlos en el catálogo; si empatan, primero el más reciente.
export function frequentExercises(entries, limit = 8, now = Date.now()) {
  const uses = new Map();
  for (const entry of entries) {
    const time = new Date(entry.recordedAt).getTime() || 0;
    if (now - time > 90 * 864e5) continue;
    const use = uses.get(entry.exerciseId) || { count: 0, last: 0 };
    uses.set(entry.exerciseId, { count: use.count + 1, last: Math.max(use.last, time) });
  }
  return [...uses].sort(([, a], [, b]) => b.count - a.count || b.last - a.last).slice(0, limit).map(([id]) => id);
}

export function muscleGroupSets(sessions) {
  const groups = new Map();
  for (const session of sessions) for (const entry of session.entries) {
    const completed = entry.sets.filter(countsSet).length;
    if (completed) groups.set(entry.muscleGroup || 'other', (groups.get(entry.muscleGroup || 'other') || 0) + completed);
  }
  return [...groups].map(([id, sets]) => ({ id, sets })).sort((a, b) => b.sets - a.sets || a.id.localeCompare(b.id));
}
