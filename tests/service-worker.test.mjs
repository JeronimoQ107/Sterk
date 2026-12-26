// PWA-01, PWA-02 y PWA-03: el service worker instala versiones completas, no mezcla archivos de dos versiones,
// no borra cachés ajenas y solo descarga las ilustraciones que cambian. Usa cachés y red simuladas; no sustituye probar Safari en un iPhone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { mediaList } from '../scripts/ilustraciones.mjs';

const root = new URL('../', import.meta.url);
const source = fs.readFileSync(new URL('service-worker.js', root), 'utf8');
const ORIGIN = 'https://sterk.example';
const BASE = `${ORIGIN}/app/`;

// Tres ilustraciones de ejemplo en lugar de las reales: nombre → contenido publicado.
const VIDEO = 'barbell-squat-claro.mp4';
const ART = { 'a.webp': 'imagen a', 'b.webp': 'imagen b', [VIDEO]: 'vídeo de la sentadilla' };
const artUrl = (file) => `${BASE}assets/exercises/${file}`;
const hash = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);
const artKey = (file, content) => `${artUrl(file)}?v=${hash(content)}`;
// Respuesta mínima: cuerpo, estado y cabeceras, para las ilustraciones y las respuestas por rangos.
class Response {
  constructor(body, init = {}) { this.body = body; this.status = init.status ?? 200; this.ok = this.status < 300; this.headers = new Map(Object.entries(init.headers || {})); }
  async arrayBuffer() { return Uint8Array.from(Buffer.from(this.body)).buffer; }
  static error() { return { type: 'error' }; }
}
// Red con lo publicado: las ilustraciones devuelven su contenido; lo demás, un texto con su dirección.
const published = (art = ART) => (request) => {
  const file = new URL(request.url).pathname.split('/assets/exercises/')[1];
  if (file === undefined) return new Response(`red:${request.url}`);
  return file in art ? new Response(art[file], { headers: { 'Content-Type': file.endsWith('.mp4') ? 'video/mp4' : 'image/webp' } }) : new Response('', { status: 404 });
};

function loadWorker({ art = ART, network = published(art), caches: initial = {}, stores = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))])), version = '' } = {}) {
  const media = Object.fromEntries(Object.entries(art).map(([file, content]) => [`./assets/exercises/${file}`, hash(content)]));
  const code = source.replace(/const MEDIA = \{[\s\S]*?\};/, () => `const MEDIA = ${JSON.stringify(media)};`).replace(/(const CACHE_NAME = "[^"]+)"/, `$1${version}"`);
  const listeners = {};
  const requests = [];
  const lifecycle = { skipWaiting: 0, claim: 0 };
  const urlOf = (request) => (typeof request === 'string' ? new URL(request, BASE).href : request.url);
  class Request {
    constructor(url, init = {}) {
      this.url = new URL(url, BASE).href;
      this.method = init.method || 'GET';
      this.mode = init.mode || 'cors';
      this.cache = init.cache || 'default';
      this.headers = new Map(Object.entries(init.headers || {}));
    }
  }
  const fetch = async (request) => {
    requests.push(request);
    const response = network(request);
    if (!response) throw new TypeError('Sin conexión');
    return response;
  };
  const cacheFor = (store) => ({
    // Como en el navegador, addAll no guarda nada si una respuesta falla.
    async addAll(list) {
      const responses = [];
      for (const request of list) {
        const response = await fetch(request);
        if (!response.ok) throw new TypeError('Respuesta no válida');
        responses.push([urlOf(request), response]);
      }
      responses.forEach(([url, response]) => store.set(url, response));
    },
    async match(request, { ignoreSearch = false } = {}) {
      const url = new URL(urlOf(request));
      if (ignoreSearch) url.search = '';
      return store.get(url.href);
    },
    async put(request, response) { store.set(urlOf(request), response); },
    async keys() { return [...store.keys()].map((url) => ({ url })); },
    async delete(request) { return store.delete(urlOf(request)); },
  });
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      return cacheFor(stores.get(name));
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(request) {
      for (const store of stores.values()) if (store.has(urlOf(request))) return store.get(urlOf(request));
      return undefined;
    },
  };
  const self = {
    location: new URL(`${BASE}service-worker.js`),
    addEventListener(type, listener) { listeners[type] = listener; },
    async skipWaiting() { lifecycle.skipWaiting += 1; },
    clients: { async claim() { lifecycle.claim += 1; } },
  };
  vm.runInNewContext(code, { self, caches, fetch, Request, Response, URL, Promise, Number, Math, String, crypto: webcrypto });
  const cacheName = /const CACHE_NAME = "([^"]+)"/.exec(code)[1];
  const dispatch = async (type, extra = {}) => {
    let pending;
    const event = { ...extra, waitUntil(promise) { pending = promise; }, respondWith(promise) { pending = promise; } };
    listeners[type](event);
    return pending;
  };
  const artRequests = () => requests.map((request) => request.url).filter((url) => url.includes('/assets/exercises/')).sort();
  const ask = (url, init) => dispatch('fetch', { request: new Request(url, init) });
  return { stores, requests, artRequests, lifecycle, cacheName, dispatch, ask, Request };
}
const MEDIA_CACHE = 'sterk-media';
const text = async (response) => Buffer.from(await response.arrayBuffer()).toString();

const shell = () => JSON.parse(/const APP_SHELL = (\[[\s\S]*?\]);/.exec(source)[1].replace(/,\s*\]/, ']'));

test('PWA-02: installing downloads every app file from the network, bypassing the HTTP cache', async () => {
  const worker = loadWorker();
  await worker.dispatch('install');
  assert.equal(worker.requests.length, shell().length + Object.keys(ART).length);
  assert(worker.requests.every((request) => request.cache === 'reload'));
  assert.equal(worker.stores.get(worker.cacheName).size, shell().length);
  assert.equal(worker.stores.get(MEDIA_CACHE).size, Object.keys(ART).length);
  assert.equal(worker.lifecycle.skipWaiting, 1);
});

test('PWA-02: if one file fails, nothing of the new version is used', async () => {
  const worker = loadWorker({ network: (request) => (request.url.endsWith('/src/storage.js') ? new Response('', { status: 500 }) : published()(request)) });
  await assert.rejects(worker.dispatch('install'));
  assert.equal(worker.stores.get(worker.cacheName)?.size ?? 0, 0);
  assert.equal(worker.lifecycle.skipWaiting, 0);
});

test('PWA-02: requests are answered only from this version cache, never from an older one', async () => {
  const worker = loadWorker({ caches: { 'sterk-v1-7-3': { [`${BASE}src/storage.js`]: 'storage antiguo' } } });
  await worker.dispatch('install');
  const response = await worker.dispatch('fetch', { request: new worker.Request(`${BASE}src/storage.js`) });
  assert.equal(response.body, `red:${BASE}src/storage.js`);
});

test('PWA-01: activating removes older Sterk caches and keeps the rest of the origin', async () => {
  const worker = loadWorker({ caches: { 'sterk-v1-7-3': {}, 'otra-app': {} } });
  await worker.dispatch('install');
  await worker.dispatch('activate');
  assert.deepEqual([...worker.stores.keys()].sort(), ['otra-app', MEDIA_CACHE, worker.cacheName].sort());
  assert.equal(worker.lifecycle.claim, 1);
});

test('PWA-01: offline, navigation opens the saved app but a missing resource is not replaced by HTML', async () => {
  let online = true;
  const worker = loadWorker({ network: (request) => (online ? published()(request) : null) });
  await worker.dispatch('install');
  online = false;

  const page = await worker.dispatch('fetch', { request: new worker.Request(`${BASE}?source=pwa`, { mode: 'navigate' }) });
  assert.equal(page.body, `red:${BASE}`);
  const other = await worker.dispatch('fetch', { request: new worker.Request(`${BASE}historial`, { mode: 'navigate' }) });
  assert.equal(other.body, `red:${BASE}index.html`);
  const script = await worker.dispatch('fetch', { request: new worker.Request(`${BASE}src/nuevo.js`) });
  assert.equal(script.type, 'error');
});

test('PWA-02: a saved video asked by ranges, as Safari does, is answered with only those bytes (206)', async () => {
  const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
  const video = artUrl(VIDEO);
  const worker = loadWorker({ art: { ...ART, [VIDEO]: bytes } });
  await worker.dispatch('install');
  const ask = (range) => worker.dispatch('fetch', { request: new worker.Request(video, { headers: { range } }) });

  const first = await ask('bytes=0-1');
  assert.equal(first.status, 206);
  assert.deepEqual([...new Uint8Array(first.body)], [0, 1]);
  assert.equal(first.headers.get('Content-Range'), 'bytes 0-1/100');
  assert.equal(first.headers.get('Content-Type'), 'video/mp4');
  const rest = await ask('bytes=90-');
  assert.deepEqual([...new Uint8Array(rest.body)], [90, 91, 92, 93, 94, 95, 96, 97, 98, 99]);
  assert.equal(rest.headers.get('Content-Range'), 'bytes 90-99/100');
  assert.equal((await ask('bytes=200-')).status, 416);
  // Sin rango, el archivo entero como antes.
  const whole = await worker.dispatch('fetch', { request: new worker.Request(video) });
  assert.equal(whole.status, 200);
  assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), bytes);
});

test('PWA-03: a new version downloads only the illustrations that changed', async () => {
  const before = loadWorker();
  await before.dispatch('install');
  const art = { ...ART, 'b.webp': 'imagen b nueva', 'c.webp': 'imagen c' };
  delete art['a.webp'];
  const after = loadWorker({ art, stores: before.stores, version: '-nueva' });
  await after.dispatch('install');
  assert.deepEqual(after.artRequests(), [artKey('b.webp', 'imagen b nueva'), artKey('c.webp', 'imagen c')]);

  // Hasta que se active la nueva, la anterior sigue sirviendo sus propias ilustraciones.
  assert.equal(await text(await before.ask(artUrl('b.webp'))), 'imagen b');
  assert.equal(await text(await after.ask(artUrl('b.webp'))), 'imagen b nueva');
  await after.dispatch('activate');
  assert.deepEqual([...after.stores.get(MEDIA_CACHE).keys()].sort(), Object.entries(art).map(([file, content]) => artKey(file, content)).sort());
  assert.equal(after.stores.has(before.cacheName), false);
});

test('PWA-03: coming from a version that kept them in its own cache, equal ones are copied and not downloaded', async () => {
  const old = (file, content) => [artUrl(file), new Response(content, { headers: { 'Content-Type': 'video/mp4' } })];
  const worker = loadWorker({ caches: { 'sterk-v1-17-0': Object.fromEntries([old('a.webp', 'imagen a antigua'), old(VIDEO, ART[VIDEO])]), 'otra-app': Object.fromEntries([old('b.webp', ART['b.webp'])]) } });
  await worker.dispatch('install');
  assert.deepEqual(worker.artRequests(), [artKey('a.webp', ART['a.webp']), artKey('b.webp', ART['b.webp'])]);
  await worker.dispatch('activate');
  assert.equal(worker.stores.has('sterk-v1-17-0'), false);
  assert.equal(await text(await worker.ask(artUrl('a.webp'))), 'imagen a');
  const video = await worker.ask(artUrl(VIDEO), { headers: { range: 'bytes=0-1' } });
  assert.equal(video.status, 206);
  assert.equal(video.headers.get('Content-Type'), 'video/mp4');
  assert.equal(worker.requests.length, shell().length + 2);
});

test('PWA-03: an interrupted installation keeps what it saved, does not replace the version and continues later', async () => {
  const cut = loadWorker({ network: (request) => (request.url.includes('b.webp') ? null : published()(request)) });
  await assert.rejects(cut.dispatch('install'));
  assert.equal(cut.lifecycle.skipWaiting, 0);
  assert.equal(cut.stores.get(cut.cacheName)?.size ?? 0, 0);
  assert.equal(cut.stores.get(MEDIA_CACHE).size, 2);

  const retry = loadWorker({ stores: cut.stores });
  await retry.dispatch('install');
  assert.deepEqual(retry.artRequests(), [artKey('b.webp', ART['b.webp'])]);
  assert.equal(retry.lifecycle.skipWaiting, 1);
});

test('PWA-03: a stale or truncated illustration is never saved as the new one', async () => {
  const worker = loadWorker({ network: published({ ...ART, 'a.webp': 'imagen' }) });
  await assert.rejects(worker.dispatch('install'));
  assert.deepEqual([...worker.stores.get(MEDIA_CACHE).keys()].sort(), [artKey('b.webp', ART['b.webp']), artKey(VIDEO, ART[VIDEO])].sort());
});

test('PWA-01: other origins and non-GET requests are left to the browser', async () => {
  const worker = loadWorker();
  assert.equal(await worker.dispatch('fetch', { request: new worker.Request('https://fonts.example/font.woff2') }), undefined);
  assert.equal(await worker.dispatch('fetch', { request: new worker.Request(`${BASE}src/app.js`, { method: 'POST' }) }), undefined);
});

test('PWA-02: package.json, the cache name and Settings show the same version', async () => {
  const { version } = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
  const cacheName = /const CACHE_NAME = "([^"]+)"/.exec(source)[1];
  const { APP_VERSION: settings } = await import('../src/version.js');
  const { settingsDashboard } = await import('../src/dashboard.js');
  assert.match(settingsDashboard([], 0), new RegExp(`Versión ${settings.replaceAll('.', '\\.')}<`));
  assert.equal(cacheName, `sterk-v${version.replaceAll('.', '-')}`);
  assert.equal(settings, version);
});

test('PWA-02: the precache lists every app file, and every listed file exists', () => {
  const listed = shell();
  const expected = [
    './', './index.html', './manifest.json',
    ...fs.readdirSync(new URL('src/', root)).filter((file) => /\.(js|css)$/.test(file)).map((file) => `./src/${file}`),
    ...fs.readdirSync(new URL('icons/', root)).map((file) => `./icons/${file}`),
    ...fs.readdirSync(new URL('assets/fonts/', root)).map((file) => `./assets/fonts/${file}`),
  ];
  assert.deepEqual([...listed].sort(), [...expected].sort());
  for (const file of listed.filter((file) => file !== './')) assert(fs.existsSync(new URL(file, root)), file);
});

test('PWA-03: the illustration list has every file with the hash of its content', () => {
  const listed = JSON.parse(/const MEDIA = (\{[\s\S]*?\});/.exec(source)[1].replace(/,\s*\}/, '}'));
  assert.deepEqual(listed, mediaList(), 'La lista no coincide con assets/exercises/: ejecuta npm run ilustraciones');
});
