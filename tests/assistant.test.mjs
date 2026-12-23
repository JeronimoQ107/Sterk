// IA-01: el chat, sin red y con almacenamiento simulado. El servidor tiene sus propias pruebas en server/tests.
import test from 'node:test';
import assert from 'node:assert/strict';

const memory = new Map();
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) };
globalThis.requestAnimationFrame = (draw) => { draw(); return 1; };
const { storage } = await import('../src/storage.js');
const { AssistantError, askAssistant, assistantUrl, conversationMessages, eventReader, requestKind } = await import('../src/assistant-client.js');
const { createAssistant, renderReply } = await import('../src/assistant.js');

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
});

test('only answered questions travel with the new one', () => {
  const turns = [{ question: 'uno', reply: 'respuesta' }, { question: 'falló', reply: '' }, { question: 'dos', reply: '' }];
  assert.deepEqual(conversationMessages(turns), [{ role: 'user', content: 'uno' }, { role: 'assistant', content: 'respuesta' }, { role: 'user', content: 'dos' }]);
  const long = Array.from({ length: 30 }, (_, index) => ({ question: `${index}`, reply: 'r' }));
  assert.equal(conversationMessages(long).length, 17);
});

test('the reply arrives in order even when the network cuts events and letters', async () => {
  let shown = '';
  const result = await askAssistant({ ...question, onText: (piece) => { shown += piece; }, fetch: streaming(start + event({ type: 'ping' }) + text('Récord: ') + text('185×6 está bien') + end('end_turn'), 3) });
  assert.equal(shown, 'Récord: 185×6 está bien');
  assert.deepEqual(result, { model: 'claude-haiku-5-5', cut: false });
  const events = [];
  const read = eventReader((item) => events.push(item.type));
  read(new TextEncoder().encode('data: {"type":"a"}\r\n\r\ndata: {"type":"b"}\r\n\r\ndata: {"ty'));
  assert.deepEqual(events, ['a', 'b']);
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
  const state = { view: 'assistant' }, calls = [], drawn = [];
  const assistant = createAssistant({
    app: { querySelector: () => null, querySelectorAll: () => [] }, storage, state, render() { drawn.push(assistant.screen('home', 'Inicio')); }, showToast() {}, getSessions: () => [], url,
    request: (options) => { calls.push(options); return request(options); },
  });
  const click = (dataset) => assistant.handleClick({ target: { closest: (selector) => {
    const key = selector.slice(6, -1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    return key in dataset ? { dataset } : null;
  } } });
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
  return { assistant, state, calls, drawn, click, settled, html: () => assistant.screen('home', 'Inicio') };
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
  const backup = storage.exportData();
  assert.doesNotMatch(JSON.stringify(backup), /codigo-secreto|privada/);
  // El perfil sí viaja en las preferencias y se recupera; restaurar no toca el código de este teléfono.
  storage.saveSettings({ assistantProfile: {} });
  storage.importData(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(storage.getSettings().assistantProfile, { goal: 'muscle', days: 4 });
  assert.equal(storage.getAssistantCode(), 'codigo-secreto');
  storage.clearAll();
  assert.equal(storage.getAssistantCode(), '');
  assert.deepEqual(storage.getAssistantChat(), []);
});

test('damaged or full storage of the chat never blocks the training data', () => {
  storage.clearAll();
  memory.set('sterk:v1:assistant-chat', '{roto');
  assert.deepEqual(storage.getAssistantChat(), []);
  storage.checkData();
  assert.doesNotThrow(() => storage.saveSettings({ algo: 1 }));
  const { setItem } = globalThis.localStorage;
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.doesNotThrow(() => storage.saveAssistantChat([{ id: '1' }]));
  globalThis.localStorage.setItem = setItem;
});
