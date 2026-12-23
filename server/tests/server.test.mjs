// El servidor y el SDK son los reales; la API de Claude está simulada, así que las pruebas no gastan saldo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, MODELS, buildMessages, handle } from '../src/index.js';
import { SYSTEM_PROMPT } from '../src/prompt.js';
import { simulatedClaude } from '../scripts/simulated-claude.mjs';

const ORIGIN = 'https://sterk.example';
const env = { ANTHROPIC_API_KEY: 'clave-simulada', ACCESS_CODE: 'codigo-de-prueba-largo', ALLOWED_ORIGINS: `${ORIGIN}, http://127.0.0.1:8083` };
const question = (extra = {}) => ({ kind: 'chat', summary: 'Fecha de hoy: martes', messages: [{ role: 'user', content: '¿Qué entreno hoy?' }], ...extra });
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
    assert.equal(sent.body.system, SYSTEM_PROMPT);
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
