// El servidor y el SDK son los reales; la API de Claude está simulada, así que las pruebas no gastan saldo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, MODELS, buildMessages, handle } from '../src/index.js';
import { SYSTEM_PROMPT, SYSTEM_PROMPT_KG, TEXT_PROMPT } from '../src/prompt.js';
import { NEW_GROUPS, TOOLS } from '../src/tools.js';
import { MUSCLE_GROUPS } from '../../src/data.js';
import { EQUIPMENT, GOALS } from '../../src/training-summary.js';
import { simulatedClaude } from '../scripts/simulated-claude.mjs';

const ORIGIN = 'https://sterk.example';
const env = { ANTHROPIC_API_KEY: 'clave-simulada', ACCESS_CODE: 'codigo-de-prueba-largo', ALLOWED_ORIGINS: `${ORIGIN}, http://127.0.0.1:8083` };
const question = (extra = {}) => ({ kind: 'chat', summary: 'Fecha de hoy: martes', messages: [{ role: 'user', content: '¿Cómo voy?' }], ...extra });
const request = (body, { method = 'POST', code = env.ACCESS_CODE, origin = ORIGIN } = {}) => new Request('https://asistente.example/', { method, headers: { ...(origin ? { Origin: origin } : {}), ...(code ? { Authorization: `Bearer ${code}` } : {}) }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
const errorOf = async (response) => [response.status, (await response.json()).error];
console.error = () => {};

test('a chat question goes to Haiku and a routine to Sonnet, with the reply passed through as it arrives', async () => {
  for (const [kind, model] of [['chat', 'claude-haiku-5-5'], ['routine', 'claude-sonnet-5-6']]) {
    let sent;
    const response = await handle(request(question({ kind })), env, { fetch: simulatedClaude({ onRequest: (call) => { sent = call; } }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    const text = await response.text();
    assert.match(text, /event: message_start/);
    assert.match(text, /"stop_reason":"end_turn"/);
    assert.equal(sent.body.model, model);
    // Una app anterior a 1.15.0 no sabe mostrar propuestas: sigue recibiendo lo mismo que antes.
    assert.equal(sent.body.system, TEXT_PROMPT);
    assert.equal(sent.body.tools, undefined);
    assert.equal(sent.body.stream, true);
    assert.equal(sent.body.max_tokens, MODELS[kind].max_tokens);
    // Estos modelos rechazan con un 400 los parámetros de muestreo.
    for (const field of ['temperature', 'top_p', 'top_k']) assert.equal(field in sent.body, false);
    assert.equal(sent.headers.get('origin'), null);
    assert.equal(sent.body.fallbacks, kind === 'routine' ? 'default' : undefined);
    assert.equal(sent.headers.get('anthropic-beta'), kind === 'routine' ? 'server-side-fallback-2026-07-01' : null);
  }
});

test('the summary goes once, in the first message, and is marked for reuse', () => {
  const messages = buildMessages({ summary: 'RESUMEN', messages: [{ role: 'user', content: 'uno' }, { role: 'assistant', content: 'dos' }, { role: 'user', content: 'tres' }] });
  assert.deepEqual(messages, [
    { role: 'user', content: [{ type: 'text', text: '<entrenamientos>\nRESUMEN\n</entrenamientos>', cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'uno' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'dos' }] },
    { role: 'user', content: [{ type: 'text', text: 'tres', cache_control: { type: 'ephemeral' } }] },
  ]);
});

test('the current app gets the tools, and the proposal passes through as it is written', async () => {
  let sent;
  const response = await handle(request(question({ actions: true, kind: 'routine', messages: [{ role: 'user', content: 'Crea una rutina' }] })), env, { fetch: simulatedClaude({ onRequest: (call) => { sent = call.body; } }) });
  const text = await response.text();
  assert.equal(sent.system, SYSTEM_PROMPT);
  assert.deepEqual(sent.tools.map((tool) => tool.name), ['proponer_plan', 'ajustar_entrenamiento', 'guardar_perfil']);
  assert(sent.tools.every((tool) => tool.eager_input_streaming === true));
  // Sonnet 5.6 rechaza forzar una herramienta: solo se limita a una por respuesta.
  assert.deepEqual(sent.tool_choice, { type: 'auto', disable_parallel_tool_use: true });
  assert.match(text, /"type":"tool_use".*"name":"proponer_plan"/);
  assert.match(text, /"stop_reason":"tool_use"/);
});

test('LOAD-02: a question in kilograms gets instructions and tools in kilograms; any other value, pounds', async () => {
  const ask = async (extra) => { let sent; const response = await handle(request(question({ actions: true, kind: 'routine', messages: [{ role: 'user', content: 'Crea una rutina' }], ...extra })), env, { fetch: simulatedClaude({ onRequest: (call) => { sent = call.body; } }) }); return { sent, text: await response.text() }; };
  const kilos = await ask({ unit: 'kg' });
  assert.equal(kilos.sent.system, SYSTEM_PROMPT_KG);
  assert.match(SYSTEM_PROMPT_KG, /kilogramos \(kg\)/);
  const schema = JSON.stringify(kilos.sent.tools);
  assert.match(schema, /"peso_kg".*"subir_kg".*"peso_kg"/s);
  assert.doesNotMatch(schema, /_lb|libras/);
  for (const extra of [{}, { unit: 'lb' }, { unit: 'stone' }, { unit: { kg: 1 } }]) {
    const { sent } = await ask(extra);
    assert.equal(sent.system, SYSTEM_PROMPT);
    assert.deepEqual(sent.tools, JSON.parse(JSON.stringify(TOOLS)));
  }
  assert.doesNotMatch(JSON.stringify(TOOLS), /_kg|kilogramos/);
});

test('the tools only offer values the app understands', () => {
  assert.deepEqual(NEW_GROUPS, Object.keys(MUSCLE_GROUPS));
  const profile = TOOLS.find((tool) => tool.name === 'guardar_perfil').input_schema.properties;
  assert.deepEqual(profile.objetivo.enum, Object.keys(GOALS));
  assert.deepEqual(profile.equipo.enum, Object.keys(EQUIPMENT));
});

test('an earlier proposal goes back with what the person did with it, and the live workout with the last question', () => {
  const action = { name: 'proponer_plan', input: { nombre: 'x' }, result: 'La persona la guardó.' };
  const body = { actions: true, summary: 'R', now: 'EN CURSO', messages: [{ role: 'user', content: 'uno' }, { role: 'assistant', content: '', action }, { role: 'user', content: 'dos' }] };
  assert.deepEqual(buildMessages(body).slice(1), [
    { role: 'assistant', content: [{ type: 'tool_use', id: 'propuesta_1', name: 'proponer_plan', input: { nombre: 'x' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'propuesta_1', content: 'La persona la guardó.' }, { type: 'text', text: '<ahora>\nEN CURSO\n</ahora>' }, { type: 'text', text: 'dos' }] },
  ]);
  assert.deepEqual(buildMessages({ ...body, now: undefined }).at(-1).content.at(-1), { type: 'text', text: 'dos', cache_control: { type: 'ephemeral' } });
  const bad = (extra) => ({ ...body, messages: [body.messages[0], { ...body.messages[1], ...extra }, body.messages[2]] });
  for (const wrong of [bad({ action: { ...action, name: 'borrar_todo' } }), bad({ action: { ...action, input: 'x' } }), bad({ action: { ...action, result: '' } }), bad({ action: { ...action, result: 'x'.repeat(LIMITS.result + 1) } }), bad({ action: { ...action, input: { nombre: 'x'.repeat(LIMITS.text) } } }), bad({ action: null }), { ...body, actions: undefined }, { ...body, now: 'x'.repeat(LIMITS.now + 1) }, { ...body, now: 7 }, { ...body, messages: [{ ...body.messages[0], action }] }]) assert.equal(buildMessages(wrong), null);
});

test('without the right code nothing reaches Claude', async () => {
  const fetch = () => assert.fail('no debía llamar a Claude');
  for (const code of [null, 'otro-codigo-cualquiera', `${env.ACCESS_CODE}x`]) assert.deepEqual(await errorOf(await handle(request(question(), { code }), env, { fetch })), [401, 'code']);
  // Un servidor a medio configurar no queda abierto.
  for (const missing of [{ ACCESS_CODE: '' }, { ACCESS_CODE: 'corto' }, { ANTHROPIC_API_KEY: '' }]) assert.deepEqual(await errorOf(await handle(request(question(), { code: missing.ACCESS_CODE || env.ACCESS_CODE }), { ...env, ...missing }, { fetch })), [500, 'setup']);
});

test('other sites are rejected, and the browser preflight is answered only for the app', async () => {
  assert.deepEqual(await errorOf(await handle(request(question(), { origin: 'https://otra.example' }), env)), [403, 'origin']);
  assert.deepEqual(await errorOf(await handle(request(question(), { origin: null }), env)), [403, 'origin']);
  const preflight = await handle(request(undefined, { method: 'OPTIONS', code: null }), env);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
});

test('checking the code does not call Claude', async () => {
  const fetch = () => assert.fail('no debía llamar a Claude');
  assert.equal((await handle(request(undefined, { method: 'GET' }), env, { fetch })).status, 204);
  assert.equal((await handle(request(undefined, { method: 'GET', code: 'incorrecto' }), env, { fetch })).status, 401);
});

test('malformed or oversized questions are rejected before spending anything', async () => {
  const fetch = () => assert.fail('no debía llamar a Claude');
  const bad = [
    'no es json', 'null', '[]', question({ kind: 'opus' }), question({ kind: 'constructor' }), question({ summary: '' }), question({ summary: 'x'.repeat(LIMITS.summary + 1) }),
    question({ messages: [] }), question({ messages: [{ role: 'assistant', content: 'hola' }] }), question({ messages: [{ role: 'user', content: ' ' }] }), question({ messages: [null] }),
    question({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }),
    question({ messages: [{ role: 'system', content: 'a' }] }), question({ messages: [{ role: 'user', content: 'x'.repeat(LIMITS.text + 1) }] }),
  ];
  for (const body of bad) assert.deepEqual(await errorOf(await handle(request(body), env, { fetch })), [400, 'format'], JSON.stringify(body).slice(0, 80));
  assert.deepEqual(await errorOf(await handle(request('x'.repeat(LIMITS.body + 1)), env, { fetch })), [413, 'too_long']);
});

test('API failures become codes the app can explain, without technical details', async () => {
  for (const [text, expected] of [['sin saldo', [402, 'budget']], ['saturado', [503, 'busy']], ['sin clave', [500, 'setup']]]) {
    const response = await handle(request(question({ messages: [{ role: 'user', content: text }] })), env, { fetch: simulatedClaude() });
    assert.deepEqual(await errorOf(response), expected);
  }
  const spendCap = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'x', details: { error_code: 'enforced_spend_limit_reached' } } }), { status: 429, headers: { 'Content-Type': 'application/json', 'x-should-retry': 'false' } });
  assert.deepEqual(await errorOf(await handle(request(question()), env, { fetch: spendCap })), [402, 'budget']);
  const rejected = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'x' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  assert.deepEqual(await errorOf(await handle(request(question()), env, { fetch: rejected })), [502, 'rejected']);
  const offline = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await errorOf(await handle(request(question()), env, { fetch: offline })), [502, 'unavailable']);
});

test('stopping the reply also stops it at Claude', async () => {
  let cancelled = false;
  const response = await handle(request(question()), env, { fetch: simulatedClaude({ delay: 5, onCancel: () => { cancelled = true; } }) });
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
  assert.equal(cancelled, true);
});
