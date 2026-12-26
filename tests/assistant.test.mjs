// IA-01: el chat, sin red y con almacenamiento simulado. El servidor tiene sus propias pruebas en server/tests.
import test from 'node:test';
import assert from 'node:assert/strict';

const memory = new Map();
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) };
globalThis.requestAnimationFrame = (draw) => { draw(); return 1; };
const { storage } = await import('../src/storage.js');
const { AssistantError, askAssistant, assistantUrl, conversationMessages, eventReader, replyCost, requestKind } = await import('../src/assistant-client.js');
const { createAssistant, renderReply } = await import('../src/assistant.js');
const { createRoutines } = await import('../src/routine-view.js');
const { setWeightUnit, toPounds } = await import('../src/units.js');

const event = (data) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
const text = (value) => event({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: value } });
const start = event({ type: 'message_start', message: { model: 'claude-haiku-5-5' } });
const end = (reason) => event({ type: 'message_delta', delta: { stop_reason: reason } }) + event({ type: 'message_stop' });
// Entrega los bytes en trozos pequeños para cortar eventos y tildes por la mitad.
function streaming(body, size = 7) {
  const bytes = new TextEncoder().encode(body);
  return async () => new Response(new ReadableStream({ start(controller) { for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size)); controller.close(); } }));
}
const question = { url: 'https://asistente.example', code: 'c', kind: 'chat', summary: 's', messages: [], onText() {} };
const failsWith = (code) => (error) => error instanceof AssistantError && error.code === code;

test('Sonnet is used only to create or change routines', () => {
  for (const ask of ['Crea una rutina para mi semana', 'Hazme un plan de 4 días', 'ármame una rutina', '¿Me puedes hacer una rutina de pierna?', 'Diséñame un programa de fuerza', 'Cambia mi rutina de pecho']) assert.equal(requestKind(ask), 'routine', ask);
  for (const ask of ['¿Qué entreno hoy?', '¿Cómo va mi último mes?', '¿Dónde estoy estancado?', '¿Qué tal fue mi rutina de ayer?', 'Dame mi récord en Bench Press', '¿Cambio el press por mancuernas?']) assert.equal(requestKind(ask), 'chat', ask);
  // Tras una rutina, pedir un cambio sigue con Sonnet; una duda normal vuelve a Haiku.
  assert.equal(requestKind('Quita las dominadas', 'routine'), 'routine');
  assert.equal(requestKind('¿Por qué cuatro series?', 'routine'), 'chat');
  for (const ask of ['más corta', 'sin peso muerto', 'mejor con mancuernas', 'solo tres días']) assert.equal(requestKind(ask, 'routine'), 'routine', ask);
  assert.equal(requestKind('¿Es mejor con barra?', 'routine'), 'chat');
  assert.equal(requestKind('Convierte esta rutina de mi entrenador'), 'routine');
  assert.equal(requestKind('Lunes: banca 4x8, inclinado 3x10, fondos 3x12. Martes: remo 4x8, jalón 3x10, curl 3 x 12'), 'routine');
  assert.equal(requestKind('Hoy hice 3x10 en banca, ¿está bien?'), 'chat');
  // Al terminar un entrenamiento se pide un análisis, no una rutina nueva.
  assert.equal(requestKind('Analiza el entrenamiento que acabo de terminar. ¿Qué hago distinto la próxima vez?', 'routine'), 'chat');
  // Un entrenamiento suelto lo prepara Haiku.
  assert.equal(requestKind('Prepárame un entrenamiento para hoy'), 'chat');
});

test('the cost adds up every kind of token at the price of the model that answered', () => {
  const usage = { input_tokens: 1000, cache_creation_input_tokens: 8000, cache_read_input_tokens: 8000, output_tokens: 2000 };
  assert.equal(replyCost('claude-haiku-5-5', usage).toFixed(6), '0.002180');
  assert.equal(replyCost('claude-sonnet-5-6', usage).toFixed(6), '0.042800');
  assert.equal(replyCost('claude-haiku-5-5'), 0);
});

test('only answered questions travel with the new one', () => {
  const turns = [{ question: 'uno', reply: 'respuesta' }, { question: 'falló', reply: '' }, { question: 'dos', reply: '' }];
  assert.deepEqual(conversationMessages(turns), [{ role: 'user', content: 'uno' }, { role: 'assistant', content: 'respuesta' }, { role: 'user', content: 'dos' }]);
  const long = Array.from({ length: 30 }, (_, index) => ({ question: `${index}`, reply: 'r' }));
  assert.equal(conversationMessages(long).length, 17);
  // Una propuesta sin texto también es una respuesta, y viaja con lo que se hizo con ella.
  const action = { name: 'proponer_plan', input: { dias: [] } };
  const sent = (result) => conversationMessages([{ question: 'uno', reply: '', action: { ...action, result, routineId: 'privado' } }, { question: 'dos', reply: '' }])[1];
  assert.deepEqual(sent('saved'), { role: 'assistant', content: '', action: { ...action, result: 'La persona la guardó en sus rutinas.' } });
  assert.match(sent(undefined).action.result, /todavía no/);
  // Una conversación con textos enormes pierde lo más antiguo antes que ser rechazada por el servidor.
  const heavy = conversationMessages(Array.from({ length: 9 }, (_, index) => ({ question: `${index}`, reply: 'x'.repeat(12000) })));
  assert.deepEqual(heavy.filter((message) => message.role === 'user').map((message) => message.content), ['4', '5', '6', '7', '8']);
});

test('the reply arrives in order even when the network cuts events and letters', async () => {
  let shown = '';
  const result = await askAssistant({ ...question, onText: (piece) => { shown += piece; }, fetch: streaming(start + event({ type: 'ping' }) + text('Récord: ') + text('185×6 está bien') + end('end_turn'), 3) });
  assert.equal(shown, 'Récord: 185×6 está bien');
  assert.deepEqual(result, { model: 'claude-haiku-5-5', cut: false, usage: {}, action: null });
  const events = [];
  const read = eventReader((item) => events.push(item.type));
  read(new TextEncoder().encode('data: {"type":"a"}\r\n\r\ndata: {"type":"b"}\r\n\r\ndata: {"ty'));
  assert.deepEqual(events, ['a', 'b']);
});

const tool = (json, reason = 'tool_use', name = 'proponer_plan') => event({ type: 'message_start', message: { model: 'claude-sonnet-5-6', usage: { input_tokens: 10, cache_creation_input_tokens: 5, output_tokens: 1 } } })
  + event({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't', name, input: {} } })
  + json.match(/[\s\S]{1,9}/g).map((piece) => event({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: piece } })).join('')
  + event({ type: 'message_delta', delta: { stop_reason: reason }, usage: { input_tokens: null, output_tokens: 90 } });

test('a proposal arrives piece by piece and only counts when it is complete', async () => {
  const input = { motivo: 'Más tirón', dias: [{ nombre: 'Día', ejercicios: [] }] }, seen = [];
  const result = await askAssistant({ ...question, onAction: ({ name, json }) => seen.push([name, json.length]), fetch: streaming(tool(JSON.stringify(input))) });
  assert.deepEqual(result, { model: 'claude-sonnet-5-6', cut: false, usage: { input_tokens: 10, cache_creation_input_tokens: 5, output_tokens: 90 }, action: { name: 'proponer_plan', input } });
  assert.deepEqual(seen[0], ['proponer_plan', 0]);
  assert(seen.length > 3 && seen.at(-1)[1] === JSON.stringify(input).length);
  // Cortada, con JSON roto o que no es un objeto: se avisa, nunca se muestra a medias.
  for (const [json, reason] of [[JSON.stringify(input), 'max_tokens'], ['{"dias": [', 'tool_use'], ['[1]', 'tool_use'], ['null', 'tool_use']]) await assert.rejects(askAssistant({ ...question, fetch: streaming(tool(json, reason)) }), failsWith('proposal'));
  await assert.rejects(askAssistant({ ...question, fetch: streaming(tool('{"a":1}', 'refusal')) }), failsWith('refused'));
  let sent;
  await askAssistant({ ...question, now: 'EN CURSO', fetch: async (url, options) => { sent = JSON.parse(options.body); return streaming(start + text('a') + end('end_turn'))(); } });
  assert.deepEqual([sent.actions, sent.now], [true, 'EN CURSO']);
});

test('a refused, cut, empty or dropped reply is never presented as complete', async () => {
  assert.equal((await askAssistant({ ...question, fetch: streaming(start + text('a') + end('max_tokens')) })).cut, true);
  await assert.rejects(askAssistant({ ...question, fetch: streaming(start + end('refusal')) }), failsWith('refused'));
  await assert.rejects(askAssistant({ ...question, fetch: streaming(start + end('end_turn')) }), failsWith('unavailable'));
  await assert.rejects(askAssistant({ ...question, fetch: streaming(start + text('a medias')) }), failsWith('interrupted'));
  await assert.rejects(askAssistant({ ...question, fetch: streaming(start + text('a') + event({ type: 'error', error: { type: 'overloaded_error' } })) }), failsWith('busy'));
});

test('server and network failures have a clear reason, and silence does not wait forever', async () => {
  const answer = (status, error) => async () => new Response(JSON.stringify({ error }), { status });
  for (const [status, code] of [[401, 'code'], [402, 'budget'], [503, 'busy'], [413, 'too_long']]) await assert.rejects(askAssistant({ ...question, fetch: answer(status, code) }), failsWith(code));
  await assert.rejects(askAssistant({ ...question, fetch: async () => new Response('<html>', { status: 502 }) }), failsWith('unavailable'));
  await assert.rejects(askAssistant({ ...question, fetch: async () => { throw new TypeError('Failed to fetch'); } }), failsWith('unavailable'));
  const silent = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  await assert.rejects(askAssistant({ ...question, silence: 5, fetch: silent }), failsWith('unavailable'));
});

test('replies are shown as text with basic format, never as HTML', () => {
  assert.equal(renderReply('Hola **tú** <img src=x onerror=alert(1)>'), '<p>Hola <strong>tú</strong> &lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(renderReply('Uno\n\nDos\ntres'), '<p>Uno</p><p>Dos<br>tres</p>');
  assert.equal(renderReply('- a\n\n- b\n1. c'), '<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>');
  const routine = renderReply('### Día 1 · Empuje\n- **Bench Press:** 4 × 6–8, 180 lb\n- <b>x</b>: 3 × 8');
  assert.match(routine, /^<h3 class="ui-group-header">Día 1 · Empuje<\/h3><div class="ui-group">/);
  assert.match(routine, /<strong>Bench Press<\/strong><span class="ui-muted">4 × 6–8, 180 lb<\/span>/);
  assert.doesNotMatch(routine, /<b>/);
});

function chat({ request, url = 'https://asistente.example', code = 'codigo' } = {}) {
  if (code) storage.saveAssistantCode(code);
  const state = { view: 'assistant', assistantFrom: 'home' }, calls = [], drawn = [], toasts = [];
  let session = 0;
  const routines = createRoutines({ storage, state, render() {}, showToast() {}, getSessions: () => [], uid: () => `id-${session += 1}`, begin(create, plan, onStart) { const exercises = create(); storage.saveActiveSession({ id: `s${session += 1}`, startedAt: new Date().toISOString(), exerciseIndex: 0, exercises }); onStart(`s${session}`); } });
  const assistant = createAssistant({
    routines, showSession: (value) => storage.saveActiveSession(value),
    app: { querySelector: () => null, querySelectorAll: () => [] }, storage, state, render() { drawn.push(assistant.screen('home', 'Inicio')); }, showToast: (message) => toasts.push(message), getSessions: () => [], url,
    request: (options) => { calls.push(options); return request(options); },
  });
  const click = (dataset) => assistant.handleClick({ target: { closest: (selector) => {
    const key = selector.slice(6, -1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    return key in dataset ? { dataset } : null;
  } } });
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
  return { assistant, state, calls, drawn, toasts, click, settled, html: () => assistant.screen('home', 'Inicio') };
}

test('without a published server or an access code the app shows nothing new', () => {
  storage.clearAll();
  assert.equal(assistantUrl('sterk.example'), 'https://sterk-assistant.sterk-assistant.workers.dev');
  const unpublished = chat({ url: '', code: 'codigo' });
  assert.equal(unpublished.assistant.active(), false);
  assert.equal(unpublished.assistant.settings(), '');
  storage.clearAll();
  const inactive = chat({ code: '' });
  assert.equal(inactive.assistant.active(), false);
  assert.match(inactive.assistant.settings(), /Activar asistente/);
});

test('a question is answered, saved and recovered after closing the app', async () => {
  storage.clearAll();
  storage.saveSettings({ assistantProfile: { goal: 'strength' } });
  const { click, calls, settled, html } = chat({ request: async ({ onText }) => { onText('Entrena '); onText('espalda.'); return { model: 'claude-haiku-5-5', cut: false }; } });
  click({ assistantAsk: '¿Qué entreno hoy?' });
  await settled();
  assert.equal(calls[0].kind, 'chat');
  assert.match(calls[0].summary, /Objetivo: Ganar fuerza/);
  assert.deepEqual(calls[0].messages, [{ role: 'user', content: '¿Qué entreno hoy?' }]);
  assert.match(html(), /Entrena espalda\..*Respondió Haiku/);
  assert.match(chat({ request: () => {} }).html(), /Entrena espalda\./);
});

test('a second question waits for the first, and stopping keeps what had arrived', async () => {
  storage.clearAll();
  const { click, calls, drawn, settled, html } = chat({ request: ({ onText, signal }) => new Promise((_, reject) => { onText('A medias'); signal.addEventListener('abort', () => reject(signal.reason)); }) });
  click({ assistantAsk: 'uno' });
  click({ assistantAsk: 'dos' });
  assert.equal(calls.length, 1);
  // El botón de detener debe estar en pantalla desde el primer dibujo.
  assert.match(drawn[0], /Pensando.*Detener la respuesta/);
  // Si iOS cierra la app en este momento, al volver no se queda esperando para siempre.
  assert.match(chat({ request: () => {} }).html(), /se interrumpió.*Reintentar/);
  click({ action: 'assistant-stop' });
  await settled();
  assert.match(html(), /A medias.*Respuesta detenida.*Reintentar/);
});

test('a failure explains itself, can be retried, and a new question replaces it', async () => {
  storage.clearAll();
  let fail = true;
  const { click, calls, settled, html } = chat({ request: async ({ onText }) => { if (fail) throw new AssistantError('budget'); onText('Listo'); return { model: 'claude-sonnet-5-6', cut: false }; } });
  click({ assistantAsk: 'Crea una rutina' });
  await settled();
  assert.match(html(), /Se agotó el saldo.*Reintentar/);
  fail = false;
  click({ action: 'assistant-retry' });
  await settled();
  assert.match(html(), /Listo.*Respondió Sonnet/);
  assert.equal(calls[1].messages.length, 1);
  fail = true;
  click({ assistantAsk: 'otra' }); await settled();
  click({ assistantAsk: 'una más' }); await settled();
  assert.doesNotMatch(html(), />otra</);
});

const proposing = (name, input, extra = {}) => async ({ onAction }) => { onAction({ name, json: JSON.stringify(input).slice(0, -5) }); return { model: 'claude-haiku-5-5', cut: false, usage: { output_tokens: 1000 }, action: { name, input }, ...extra }; };
const exercise = (ejercicio, extra = {}) => ({ ejercicio, series: 3, reps_min: 8, reps_max: 10, peso_lb: 100, subir_lb: 5, ...extra });
const PLAN = { motivo: 'Dos días <b>bastan</b>.', nombre: 'Torso y pierna', dias: [{ nombre: 'Torso', ejercicios: [exercise('Bench Press'), exercise('Aparato raro'), exercise('Press Z', { grupo_nuevo: 'shoulders' })] }, { nombre: 'Pierna', ejercicios: [exercise('Barbell Squat')] }] };
const lastTurn = () => storage.getAssistantChat().at(-1);
// Pulsa el botón de la última tarjeta con esa acción; falla si no está en pantalla.
const press = (view, action) => { assert.match(view.html(), new RegExp(`data-action="assistant-${action}"`)); view.click({ action: `assistant-${action}`, turn: lastTurn().id }); };

test('a routine is shown first and saved only when the person asks for it', async () => {
  storage.clearAll();
  const view = chat({ request: proposing('proponer_plan', PLAN) });
  view.click({ assistantAsk: 'Crea una rutina de dos días' });
  await view.settled();
  assert.match(view.html(), /Dos días &lt;b&gt;bastan&lt;\/b&gt;\..*Día 1 · Torso.*Bench Press.*3 × 8–10 · 100 lb.*No está en tu catálogo.*Press Z.*Nuevo.*Día 2 · Pierna.*Guardar rutina.*Respondió Haiku/s);
  assert.deepEqual(storage.getRoutines(), []);
  assert.equal(storage.getExerciseCatalog().some((item) => item.custom), false);
  press(view, 'save');
  const [routine] = storage.getRoutines();
  assert.deepEqual(routine.days.map((day) => [day.name, day.exercises.map((item) => item.exercise)]), [['Torso', ['Bench Press', 'Press Z']], ['Pierna', ['Barbell Squat']]]);
  assert.equal(routine.days[0].exercises[1].exerciseId, storage.getExerciseCatalog().find((item) => item.name === 'Press Z').id);
  assert.match(view.html(), /Guardada en tus rutinas.*Ver rutina/s);
  assert.doesNotMatch(view.html(), /data-action="assistant-save"/);
  // Al reabrir la app la tarjeta sigue diciendo que está guardada; si se elimina la rutina, se puede guardar otra vez.
  assert.match(chat({ request: () => {} }).html(), /Guardada en tus rutinas/);
  storage.deleteRoutine(routine.id);
  assert.match(view.html(), /después la eliminaste.*Guardar de nuevo/s);
});

test('LOAD-02: with kilograms the question says so, and the saved routine keeps the weight that was proposed', async () => {
  storage.clearAll();
  setWeightUnit('kg');
  try {
    const inKilos = { ...PLAN, dias: [{ nombre: 'Torso', ejercicios: [{ ejercicio: 'Bench Press', series: 3, reps_min: 6, reps_max: 8, peso_kg: 60, subir_kg: 2.5 }] }, PLAN.dias[1]] };
    const view = chat({ request: proposing('proponer_plan', inKilos) });
    view.click({ assistantAsk: 'Crea una rutina' }); await view.settled();
    assert.equal(view.calls[0].unit, 'kg');
    // Un servidor sin actualizar responde en libras: el peso se omite en vez de leerse mal.
    assert.match(view.html(), /Bench Press.*3 × 6–8 · 60 kg.*Barbell Squat<\/strong><span class="ui-muted">3 × 8–10<\/span>/s);
    // Si la unidad cambia después, la tarjeta sigue diciendo el mismo peso.
    setWeightUnit('lb');
    press(view, 'save');
    assert.equal(storage.getRoutines()[0].days[0].exercises[0].weight, toPounds(60, 'kg'));
  } finally { setWeightUnit('lb'); }
  let body;
  const send = (unit) => askAssistant({ ...question, unit, fetch: async (url, options) => { body = JSON.parse(options.body); return streaming(start + text('Hola') + end('end_turn'))(); } });
  await send('kg'); assert.equal(body.unit, 'kg');
  await send('lb'); assert.equal('unit' in body, false);
});

test('changing a saved routine updates it in place, or saves a copy with another name', async () => {
  storage.clearAll();
  const view = chat({ request: proposing('proponer_plan', PLAN) });
  view.click({ assistantAsk: 'Crea una rutina' }); await view.settled();
  press(view, 'save');
  const [{ id }] = storage.getRoutines();
  const again = chat({ request: proposing('proponer_plan', { ...PLAN, reemplaza: 'torso y PIERNA', dias: PLAN.dias.slice(1).concat(PLAN.dias.slice(1)) }) });
  again.click({ assistantAsk: 'Quita el torso' }); await again.settled();
  assert.equal(again.calls[0].messages[1].action.result, 'La persona la guardó en sus rutinas.');
  assert.match(again.html(), /Actualizar «Torso y pierna».*Guardar como nueva/s);
  press(again, 'update');
  const days = () => storage.getRoutines().map((routine) => [routine.id, routine.days.length, routine.days[0].name]);
  assert.deepEqual(days(), [[id, 2, 'Pierna']]);
  // Se puede deshacer y repetir; si la rutina se edita después, deshacer ya no la pisa.
  press(again, 'undo');
  assert.deepEqual(days(), [[id, 2, 'Torso']]);
  press(again, 'update');
  assert.deepEqual(days(), [[id, 2, 'Pierna']]);
  storage.saveRoutine({ ...storage.getRoutines()[0], name: 'Torso y pierna' , nota: 1 });
  assert.doesNotMatch(again.html(), /Deshacer/);
  const copy = chat({ request: proposing('proponer_plan', PLAN) });
  copy.click({ assistantAsk: 'Otra rutina, quiero una distinta' }); await copy.settled();
  press(copy, 'save');
  assert.deepEqual(storage.getRoutines().map((routine) => routine.name), ['Torso y pierna', 'Torso y pierna 2']);
});

test('a single workout can be started from the chat', async () => {
  storage.clearAll();
  const view = chat({ request: proposing('proponer_plan', { ...PLAN, dias: [PLAN.dias[0]] }) });
  view.click({ assistantAsk: 'Prepárame un entrenamiento para hoy' }); await view.settled();
  press(view, 'start');
  const session = storage.getActiveSession();
  assert.deepEqual(session.exercises.map((item) => [item.exercise, item.status, item.sets.length, item.sets[0].weight, item.sets.some((set) => set.completed)]), [['Bench Press', 'pending', 3, 100, false], ['Press Z', 'pending', 3, 100, false]]);
  assert.match(view.html(), /Entrenamiento empezado.*Ir al entrenamiento/s);
  storage.clearActiveSession();
  assert.doesNotMatch(view.html(), /Ir al entrenamiento/);
});

test('changes to the workout in progress are previewed, applied and undone', async () => {
  storage.clearAll();
  const sets = (completed) => [{ weight: 50, reps: 8, completed }, { weight: 50, reps: 8, completed: false }];
  storage.saveActiveSession({ id: 's', startedAt: new Date().toISOString(), exerciseIndex: 0, exercises: [{ exerciseId: 'bench-press', exercise: 'Bench Press', status: 'pending', sets: sets(true) }, { exerciseId: 'lateral-raise', exercise: 'Lateral Raise', status: 'pending', sets: sets(false) }] });
  const before = JSON.stringify(storage.getActiveSession());
  const view = chat({ request: proposing('ajustar_entrenamiento', { motivo: 'Vas corto de tiempo.', cambios: [{ accion: 'quitar', ejercicio: 'Lateral Raise' }, { accion: 'quitar', ejercicio: 'Bench Press' }] }) });
  view.click({ assistantAsk: 'Me quedan 10 minutos' }); await view.settled();
  assert.match(view.calls[0].now, /Bench Press \[ahora mismo\]: 1 de 2 series hechas/);
  assert.doesNotMatch(view.calls[0].summary, /en curso, empezado/);
  assert.match(view.html(), /Quitar Lateral Raise.*Quitar Bench Press.*Ya tiene series marcadas.*Aplicar cambios/s);
  assert.equal(JSON.stringify(storage.getActiveSession()), before);
  press(view, 'apply');
  assert.deepEqual(storage.getActiveSession().exercises.map((item) => item.exercise), ['Bench Press']);
  assert.match(view.html(), /Cambios aplicados.*Deshacer/s);
  press(view, 'undo');
  assert.equal(JSON.stringify(storage.getActiveSession()), before);
  assert.match(view.html(), /Cambios deshechos/);
  assert.doesNotMatch(view.html(), /assistant-undo|assistant-apply/);
});

test('undo disappears once the workout has moved on, so it cannot erase new sets', async () => {
  storage.clearAll();
  storage.saveActiveSession({ id: 's', startedAt: new Date().toISOString(), exerciseIndex: 0, exercises: [{ exerciseId: 'bench-press', exercise: 'Bench Press', status: 'pending', sets: [{ weight: 50, reps: 8, completed: false }] }] });
  const view = chat({ request: proposing('ajustar_entrenamiento', { cambios: [{ accion: 'ajustar', ejercicio: 'Bench Press', series: 2 }] }) });
  view.click({ assistantAsk: 'Una serie más' }); await view.settled();
  press(view, 'apply');
  const session = storage.getActiveSession();
  session.exercises[0].sets[0].completed = true;
  storage.saveActiveSession(session);
  assert.doesNotMatch(view.html(), /Deshacer/);
  view.click({ action: 'assistant-undo', turn: lastTurn().id });
  assert.equal(storage.getActiveSession().exercises[0].sets[0].completed, true);
});

test('the profile keeps what the person did not mention', async () => {
  storage.clearAll();
  storage.saveSettings({ assistantProfile: { goal: 'strength', days: 3 } });
  const view = chat({ request: proposing('guardar_perfil', { motivo: 'Lo recuerdo.', dias: 4, equipo: 'constructor', notas: ' Rodilla  izquierda ', minutos: 5000 }) });
  view.click({ assistantAsk: 'Ahora entreno cuatro días y me molesta la rodilla' }); await view.settled();
  press(view, 'remember');
  assert.deepEqual(storage.getSettings().assistantProfile, { goal: 'strength', days: 4, notes: 'Rodilla izquierda' });
  assert.match(view.html(), /Guardado en tu perfil/);
});

test('a proposal the app cannot use is reported instead of shown empty', async () => {
  for (const [name, value] of [['proponer_plan', { dias: [] }], ['ajustar_entrenamiento', { cambios: 'todos' }], ['guardar_perfil', {}], ['otra_cosa', { a: 1 }]]) {
    storage.clearAll();
    const view = chat({ request: proposing(name, value) });
    view.click({ assistantAsk: 'Crea algo' }); await view.settled();
    assert.match(view.html(), /llegó incompleta.*Reintentar/s, name);
    assert.equal(lastTurn().action, undefined);
  }
});

test('conversations are kept when starting another, can be reopened, and expire from the screen after half a day', async () => {
  storage.clearAll();
  const view = chat({ request: async ({ onText }) => { onText('Vale'); return { model: 'claude-haiku-5-5', cut: false }; } });
  view.click({ assistantAsk: 'Primera' }); await view.settled();
  view.click({ action: 'assistant-new' });
  assert.match(view.html(), /Conversaciones anteriores.*Primera/s);
  view.click({ assistantAsk: 'Segunda' }); await view.settled();
  const [{ id }] = storage.getAssistantHistory();
  view.click({ conversation: id });
  assert.equal(storage.getAssistantChat()[0].question, 'Primera');
  assert.deepEqual(storage.getAssistantHistory().map((item) => item.turns[0].question), ['Segunda']);
  // Una abierta a propósito no se cierra sola, aunque sea antigua; al volver otro día con la app recién abierta, sí.
  storage.saveAssistantChat([{ id: `${Date.now() - 13 * 3600000}`, question: 'Ayer', reply: 'Hola', status: 'done' }]);
  const later = chat({ request: () => {} });
  later.assistant.enter();
  assert.doesNotMatch(later.html(), /class="chat-question"/);
  assert.equal(storage.getAssistantHistory()[0].turns[0].question, 'Ayer');
  for (let index = 0; index < 14; index += 1) storage.saveAssistantHistory([{ id: `${index}`, turns: [{ id: '1', question: 'x'.repeat(20000), reply: '', status: 'done' }] }, ...storage.getAssistantHistory()]);
  assert(storage.getAssistantHistory().length <= 7);
});

test('the spending of the month is added up and shown in Ajustes', async () => {
  storage.clearAll();
  const view = chat({ request: proposing('guardar_perfil', { dias: 4 }, { model: 'claude-sonnet-5-6', usage: { output_tokens: 3000 } }) });
  assert.match(view.assistant.settings(), /Sin preguntas todavía/);
  view.click({ assistantAsk: 'uno' }); await view.settled();
  view.click({ assistantAsk: 'dos' }); await view.settled();
  assert.match(view.assistant.settings(), /2 preguntas · unos 0,06 USD/);
  assert.equal(storage.getAssistantUsage('2020-01').questions, 0);
});

test('a reply cut because the app went to the background is asked again once', async () => {
  storage.clearAll();
  const listeners = new Set();
  globalThis.document = { visibilityState: 'visible', addEventListener: (type, fn) => listeners.add(fn), removeEventListener: (type, fn) => listeners.delete(fn) };
  const show = (value) => { document.visibilityState = value; [...listeners].forEach((listener) => listener()); };
  try {
    let fail;
    const view = chat({ request: () => new Promise((resolve, reject) => { fail = () => reject(new AssistantError('interrupted')); }) });
    view.click({ assistantAsk: 'uno' });
    show('hidden'); fail(); await view.settled();
    assert.equal(view.calls.length, 1);
    show('visible'); await view.settled();
    assert.equal(view.calls.length, 2);
    show('hidden'); show('visible'); fail(); await view.settled();
    assert.equal(view.calls.length, 2);
    assert.match(view.html(), /se interrumpió.*Reintentar/s);
  } finally { delete globalThis.document; }
});

test('a reply left halfway is filed as stopped, not as still thinking', async () => {
  storage.clearAll();
  const view = chat({ request: ({ onText }) => new Promise(() => onText('A medias')) });
  view.click({ assistantAsk: 'uno' });
  view.click({ action: 'assistant-new' });
  assert.equal(storage.getAssistantHistory()[0].turns[0].status, 'stopped');
});

test('starting a new conversation discards a reply that was still arriving', async () => {
  storage.clearAll();
  const { click, settled, html } = chat({ request: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  click({ assistantAsk: 'uno' });
  click({ action: 'assistant-new' });
  await settled();
  assert.match(html(), /Prueba con/);
  assert.deepEqual(storage.getAssistantChat(), []);
});

test('the access code and the conversation stay out of backups, and erasing all data removes them', () => {
  storage.clearAll();
  storage.saveAssistantCode('codigo-secreto');
  storage.saveAssistantChat([{ id: '1', question: 'privada', reply: 'r', status: 'done' }]);
  storage.saveSettings({ assistantProfile: { goal: 'muscle', days: 4 } });
  storage.saveAssistantHistory([{ id: '1', turns: [{ id: '1', question: 'privada', reply: 'r', status: 'done' }] }]);
  storage.addAssistantUsage('2026-12', 0.5);
  const backup = storage.exportData();
  assert.doesNotMatch(JSON.stringify(backup), /codigo-secreto|privada|usd/);
  // El perfil sí viaja en las preferencias y se recupera; restaurar no toca el código de este teléfono.
  storage.saveSettings({ assistantProfile: {} });
  storage.importData(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(storage.getSettings().assistantProfile, { goal: 'muscle', days: 4 });
  assert.equal(storage.getAssistantCode(), 'codigo-secreto');
  storage.clearAll();
  assert.equal(storage.getAssistantCode(), '');
  assert.deepEqual(storage.getAssistantChat(), []);
  assert.deepEqual([...memory.keys()].filter((key) => key.includes('assistant')), []);
});

test('damaged or full storage of the chat never blocks the training data', () => {
  storage.clearAll();
  for (const broken of ['{roto', '7', '{"a":1}', '[null,{"id":1}]']) {
    for (const key of ['chat', 'history', 'usage']) memory.set(`sterk:v1:assistant-${key}`, broken);
    assert.deepEqual(storage.getAssistantChat(), []);
    assert.deepEqual(storage.getAssistantHistory(), []);
    assert.deepEqual(storage.getAssistantUsage('2026-12'), { month: '2026-12', questions: 0, usd: 0 });
  }
  storage.checkData();
  assert.doesNotThrow(() => storage.saveSettings({ algo: 1 }));
  const { setItem } = globalThis.localStorage;
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.doesNotThrow(() => storage.saveAssistantChat([{ id: '1' }]));
  globalThis.localStorage.setItem = setItem;
});
