// La versión debe coincidir con package.json y con APP_VERSION (src/version.js); tests/service-worker.test.mjs lo comprueba.
// Cambiar este archivo es lo que hace que el iPhone descargue una versión nueva.
const CACHE_PREFIX = "sterk-";
const CACHE_NAME = "sterk-v1-19-0";
const MEDIA_CACHE = "sterk-media";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./src/styles.css",
  "./src/app.js",
  "./src/data.js",
  "./src/sets.js",
  "./src/weight-picker.js",
  "./src/weight-control.js",
  "./src/reps-control.js",
  "./src/reps-picker.js",
  "./src/icons.js",
  "./src/motion.js",
  "./src/sheet.js",
  "./src/progress-chart.js",
  "./src/dashboard.js",
  "./src/progress.js",
  "./src/training-summary.js",
  "./src/assistant-client.js",
  "./src/assistant.js",
  "./src/assistant-cards.js",
  "./src/routines.js",
  "./src/routine-view.js",
  "./src/backup.js",
  "./src/history-edit.js",
  "./src/units.js",
  "./src/storage.js",
  "./src/snapshots.js",
  "./src/version.js",
  "./src/format.js",
  "./assets/fonts/archivo.woff2",
  "./icons/icon.svg",
  "./icons/apple-touch-icon.svg",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

// PWA-03: las ilustraciones ocupan mucho más que el resto de la app y casi nunca cambian. Viven en una caché
// común a todas las versiones, guardadas con la huella de su contenido: una versión nueva solo descarga las que
// cambian. La lista se genera con `npm run ilustraciones` y las pruebas comprueban que coincide con los archivos.
const MEDIA = {
  "./assets/exercises/arnold-press-claro.mp4": "1310fc979f935510",
  "./assets/exercises/arnold-press-oscuro.mp4": "d236edbdcf5dde9d",
  "./assets/exercises/arnold-press.webp": "f3782467fd51a3bc",
  "./assets/exercises/barbell-row-claro.mp4": "18b1e3ab66a4c494",
  "./assets/exercises/barbell-row-oscuro.mp4": "27a77925fab2089e",
  "./assets/exercises/barbell-row.webp": "2c31aaefc34d0838",
  "./assets/exercises/barbell-squat-claro.mp4": "6d31fe9be42e54d6",
  "./assets/exercises/barbell-squat-oscuro.mp4": "3f9879cd1bce7e43",
  "./assets/exercises/barbell-squat.webp": "ac250e228a01c601",
  "./assets/exercises/bayesian-curl-claro.mp4": "c57a5e925dc3a13f",
  "./assets/exercises/bayesian-curl-oscuro.mp4": "a41ac16b06b50e6c",
  "./assets/exercises/bayesian-curl.webp": "2145895d84b994d5",
  "./assets/exercises/bench-press-claro.mp4": "371d623d12628ae8",
  "./assets/exercises/bench-press-oscuro.mp4": "cb996c9ae87622b5",
  "./assets/exercises/bench-press.webp": "7bbd92e5b799b98f",
  "./assets/exercises/biceps-curl-claro.mp4": "51059ae56b3664e7",
  "./assets/exercises/biceps-curl-oscuro.mp4": "127993fa3c63eba5",
  "./assets/exercises/biceps-curl.webp": "757135e3a2846cd1",
  "./assets/exercises/bulgarian-split-squat-claro.mp4": "d1565bce114254e5",
  "./assets/exercises/bulgarian-split-squat-oscuro.mp4": "052322ef02cb29bc",
  "./assets/exercises/bulgarian-split-squat.webp": "8de96d1260b7d812",
  "./assets/exercises/cable-curl-claro.mp4": "bfa344fa08e54f49",
  "./assets/exercises/cable-curl-oscuro.mp4": "c8db56caa94fc080",
  "./assets/exercises/cable-curl.webp": "9ad44a7c2f49e0c2",
  "./assets/exercises/cable-fly-claro.mp4": "23feedac6d1df8a6",
  "./assets/exercises/cable-fly-oscuro.mp4": "ecdd72838296e70c",
  "./assets/exercises/cable-fly.webp": "b6ea87d6c1500766",
  "./assets/exercises/cable-kickback-claro.mp4": "133e71516945e00f",
  "./assets/exercises/cable-kickback-oscuro.mp4": "089fc3fc9b76a195",
  "./assets/exercises/cable-kickback.webp": "11115c021e9a89e1",
  "./assets/exercises/cable-lateral-raise-claro.mp4": "7f251f0c2ca31a21",
  "./assets/exercises/cable-lateral-raise-oscuro.mp4": "db8d4176eac3180b",
  "./assets/exercises/cable-lateral-raise.webp": "44786898ee986595",
  "./assets/exercises/chest-dip-claro.mp4": "77be6997d6f4f740",
  "./assets/exercises/chest-dip-oscuro.mp4": "48583b906a55bdc4",
  "./assets/exercises/chest-dip.webp": "7735af434d77f674",
  "./assets/exercises/chest-press-machine-claro.mp4": "2083f760f5d8a885",
  "./assets/exercises/chest-press-machine-oscuro.mp4": "42cbd04381a4199a",
  "./assets/exercises/chest-press-machine.webp": "56d25a02ce2c2b89",
  "./assets/exercises/chest-supported-row-claro.mp4": "fc1da8e52b0fb57e",
  "./assets/exercises/chest-supported-row-oscuro.mp4": "15b16be8cec31613",
  "./assets/exercises/chest-supported-row.webp": "5f86bee8e93f81fc",
  "./assets/exercises/chin-up-claro.mp4": "618fe85cd86344ea",
  "./assets/exercises/chin-up-oscuro.mp4": "ac88be64bdf5a006",
  "./assets/exercises/chin-up.webp": "1c1335ddc85623e2",
  "./assets/exercises/concentration-curl-claro.mp4": "1d4bde8c907061bf",
  "./assets/exercises/concentration-curl-oscuro.mp4": "985762f122ab698a",
  "./assets/exercises/concentration-curl.webp": "6e9cc8188c49af5f",
  "./assets/exercises/dumbbell-bench-press-claro.mp4": "c6302f811551cdf7",
  "./assets/exercises/dumbbell-bench-press-oscuro.mp4": "b82d6c1316d8015d",
  "./assets/exercises/dumbbell-bench-press.webp": "0077850aaad5bd1b",
  "./assets/exercises/ez-bar-curl-claro.mp4": "8092358d8347fe21",
  "./assets/exercises/ez-bar-curl-oscuro.mp4": "d09b2bd40827d3b2",
  "./assets/exercises/ez-bar-curl.webp": "9d93977a074e7f38",
  "./assets/exercises/face-pull-claro.mp4": "9ee177b1d8ec1846",
  "./assets/exercises/face-pull-oscuro.mp4": "1094ab850219717c",
  "./assets/exercises/face-pull.webp": "3a29c7cd0febdd87",
  "./assets/exercises/front-raise-claro.mp4": "4bfcf57afd387b9d",
  "./assets/exercises/front-raise-oscuro.mp4": "01ee0878d4d361ca",
  "./assets/exercises/front-raise.webp": "f7f1531532275041",
  "./assets/exercises/goblet-squat-claro.mp4": "dbfb323e601e2cc2",
  "./assets/exercises/goblet-squat-oscuro.mp4": "e90d8a948e4c0b9e",
  "./assets/exercises/goblet-squat.webp": "7f4ae36c9a487b40",
  "./assets/exercises/hack-squat-claro.mp4": "4cbec015702b7543",
  "./assets/exercises/hack-squat-oscuro.mp4": "46d8a587ba0ef277",
  "./assets/exercises/hack-squat.webp": "d17472a32c382e14",
  "./assets/exercises/hammer-curl-claro.mp4": "415722ba1cbad294",
  "./assets/exercises/hammer-curl-oscuro.mp4": "844337e752528b78",
  "./assets/exercises/hammer-curl.webp": "a9be0da5d0ac5737",
  "./assets/exercises/hip-abduction-claro.mp4": "f3c5b151c2b40c1a",
  "./assets/exercises/hip-abduction-oscuro.mp4": "413b21ddfdba1866",
  "./assets/exercises/hip-abduction.webp": "3227ed37ff18d0ab",
  "./assets/exercises/hip-thrust-claro.mp4": "8c52023bc3c5748c",
  "./assets/exercises/hip-thrust-oscuro.mp4": "d4c1fef662565841",
  "./assets/exercises/hip-thrust.webp": "38d7eb8fc4ffed31",
  "./assets/exercises/incline-dumbbell-curl-claro.mp4": "eb50dafdc4b9bfcf",
  "./assets/exercises/incline-dumbbell-curl-oscuro.mp4": "f74dfa3c9eeaeb94",
  "./assets/exercises/incline-dumbbell-curl.webp": "568feeabe2cd13d5",
  "./assets/exercises/incline-dumbbell-press-claro.mp4": "5ec631cb32493fe9",
  "./assets/exercises/incline-dumbbell-press-oscuro.mp4": "43cb8b145007388a",
  "./assets/exercises/incline-dumbbell-press.webp": "dae2ad5cca28b241",
  "./assets/exercises/incline-press-claro.mp4": "8c9f47c2a6339a1c",
  "./assets/exercises/incline-press-oscuro.mp4": "7a46b7bba5590f4f",
  "./assets/exercises/incline-press.webp": "45591d51ccc84196",
  "./assets/exercises/lat-pulldown-claro.mp4": "cbac1ddab7fe2181",
  "./assets/exercises/lat-pulldown-oscuro.mp4": "0b8b659a97f582b5",
  "./assets/exercises/lat-pulldown.webp": "a44c8036095dbdb1",
  "./assets/exercises/lateral-raise-claro.mp4": "21cd01e078b377b7",
  "./assets/exercises/lateral-raise-oscuro.mp4": "25ce4f412228ecb3",
  "./assets/exercises/lateral-raise.webp": "f591e98d460e832c",
  "./assets/exercises/leg-extension-claro.mp4": "155184c9eb36f01c",
  "./assets/exercises/leg-extension-oscuro.mp4": "6770acbff4d3c25b",
  "./assets/exercises/leg-extension.webp": "4f098fcd00e7209c",
  "./assets/exercises/leg-press-claro.mp4": "818cb4aeefe8ee20",
  "./assets/exercises/leg-press-oscuro.mp4": "c15e563c5a15452a",
  "./assets/exercises/leg-press.webp": "8f54fb9d65c750eb",
  "./assets/exercises/lunge-claro.mp4": "a9a7c931208091e5",
  "./assets/exercises/lunge-oscuro.mp4": "a05440908825f422",
  "./assets/exercises/lunge.webp": "6a9ca95c134b327b",
  "./assets/exercises/lying-leg-curl-claro.mp4": "50a6cc82b00ad821",
  "./assets/exercises/lying-leg-curl-oscuro.mp4": "fa1ec331f6da9305",
  "./assets/exercises/lying-leg-curl.webp": "f87bffa68b0c51d8",
  "./assets/exercises/overhead-triceps-extension-claro.mp4": "654e6b53c4cf4048",
  "./assets/exercises/overhead-triceps-extension-oscuro.mp4": "c49faf253207ceef",
  "./assets/exercises/overhead-triceps-extension.webp": "8ee29865341f7199",
  "./assets/exercises/pec-deck-claro.mp4": "c105dc31f72531a4",
  "./assets/exercises/pec-deck-oscuro.mp4": "a27e128000186abf",
  "./assets/exercises/pec-deck.webp": "e646c29c2548d732",
  "./assets/exercises/power-squat-claro.mp4": "521dc7491d893fbb",
  "./assets/exercises/power-squat-oscuro.mp4": "e5fea1919515a46f",
  "./assets/exercises/power-squat.webp": "c2ab3b3013945ee2",
  "./assets/exercises/preacher-curl-claro.mp4": "55bab08c92d6d5f9",
  "./assets/exercises/preacher-curl-oscuro.mp4": "c84d6b2e8654f2f9",
  "./assets/exercises/preacher-curl.webp": "b1bab94e8e44d017",
  "./assets/exercises/pull-up-claro.mp4": "18bfba093cfaa221",
  "./assets/exercises/pull-up-oscuro.mp4": "2917943bd36050da",
  "./assets/exercises/pull-up.webp": "3a2033ffff25a8e4",
  "./assets/exercises/push-up-claro.mp4": "2260cdf44045d00a",
  "./assets/exercises/push-up-oscuro.mp4": "7cc24d777c8aec7c",
  "./assets/exercises/push-up.webp": "d50236b020c12e96",
  "./assets/exercises/rear-delt-fly-claro.mp4": "598042687d4f6263",
  "./assets/exercises/rear-delt-fly-oscuro.mp4": "9b5032c586e3e591",
  "./assets/exercises/rear-delt-fly.webp": "8029f82e23f6d8fc",
  "./assets/exercises/reverse-curl-claro.mp4": "411999a7a9bc9825",
  "./assets/exercises/reverse-curl-oscuro.mp4": "dd341841d2640999",
  "./assets/exercises/reverse-curl.webp": "b2ca785a30881fad",
  "./assets/exercises/reverse-pec-deck-claro.mp4": "2a665806b2b95eba",
  "./assets/exercises/reverse-pec-deck-oscuro.mp4": "5846eee834eba8d2",
  "./assets/exercises/reverse-pec-deck.webp": "537158296c8e5c5f",
  "./assets/exercises/reverse-wrist-curl-claro.mp4": "accd22fc20af953f",
  "./assets/exercises/reverse-wrist-curl-oscuro.mp4": "8c9ffcb026d9089f",
  "./assets/exercises/reverse-wrist-curl.webp": "1bb8f48a77f23340",
  "./assets/exercises/romanian-deadlift-claro.mp4": "addec3740cc57c70",
  "./assets/exercises/romanian-deadlift-oscuro.mp4": "fb748e91190f0c56",
  "./assets/exercises/romanian-deadlift.webp": "6073166225ebb9d0",
  "./assets/exercises/seated-calf-raise-claro.mp4": "802df5427f90e6cf",
  "./assets/exercises/seated-calf-raise-oscuro.mp4": "eee0ab0be64649b0",
  "./assets/exercises/seated-calf-raise.webp": "98e5e4bd3411d662",
  "./assets/exercises/seated-leg-curl-claro.mp4": "0870aa5d0c8ebdb2",
  "./assets/exercises/seated-leg-curl-oscuro.mp4": "866cde2ac7cc05ca",
  "./assets/exercises/seated-leg-curl.webp": "1df24f47efc8c4ed",
  "./assets/exercises/seated-row-claro.mp4": "8bf22a00dee33478",
  "./assets/exercises/seated-row-oscuro.mp4": "5679c29df1957cbf",
  "./assets/exercises/seated-row.webp": "9c4f84b29fd238b5",
  "./assets/exercises/shoulder-press-claro.mp4": "70eb114f39448007",
  "./assets/exercises/shoulder-press-oscuro.mp4": "245697b75c2b2619",
  "./assets/exercises/shoulder-press.webp": "76a8ac2f1f23e036",
  "./assets/exercises/single-arm-dumbbell-row-claro.mp4": "4fafcf65db28585f",
  "./assets/exercises/single-arm-dumbbell-row-oscuro.mp4": "90f9677f179d8cc6",
  "./assets/exercises/single-arm-dumbbell-row.webp": "0dbc3b81f657b7d7",
  "./assets/exercises/skull-crusher-claro.mp4": "cf037ed6dc688d05",
  "./assets/exercises/skull-crusher-oscuro.mp4": "12c57ca8a99d39ed",
  "./assets/exercises/skull-crusher.webp": "635d64d26763fd55",
  "./assets/exercises/standing-calf-raise-claro.mp4": "a6ef0e1078ef5365",
  "./assets/exercises/standing-calf-raise-oscuro.mp4": "180a849873a8dde7",
  "./assets/exercises/standing-calf-raise.webp": "efca6ac3bf610770",
  "./assets/exercises/straight-arm-pulldown-claro.mp4": "ada7f83430d4997a",
  "./assets/exercises/straight-arm-pulldown-oscuro.mp4": "d9f28ccf1f964432",
  "./assets/exercises/straight-arm-pulldown.webp": "fe74e1bfc7e0596c",
  "./assets/exercises/t-bar-row-claro.mp4": "b6a8e87230ea535b",
  "./assets/exercises/t-bar-row-oscuro.mp4": "75bb29d456920367",
  "./assets/exercises/t-bar-row.webp": "5f451331bbaf30ad",
  "./assets/exercises/triceps-kickback-claro.mp4": "349d309ae00bd078",
  "./assets/exercises/triceps-kickback-oscuro.mp4": "c874beda43a5f136",
  "./assets/exercises/triceps-kickback.webp": "815a6553325858b0",
  "./assets/exercises/triceps-pushdown-claro.mp4": "8a49cf35a1bfca28",
  "./assets/exercises/triceps-pushdown-oscuro.mp4": "1abccf33dac129d3",
  "./assets/exercises/triceps-pushdown.webp": "2f4f4a04df02a07a",
  "./assets/exercises/wrist-curl-claro.mp4": "58fa961c3e0acb5b",
  "./assets/exercises/wrist-curl-oscuro.mp4": "f61ef21fe37b7f50",
  "./assets/exercises/wrist-curl.webp": "d1adf06c848a1f13",
};
const mediaKey = (path) => new URL(`${path}?v=${MEDIA[path]}`, self.location.href).href;
const MEDIA_KEYS = new Map(Object.keys(MEDIA).map((path) => [new URL(path, self.location.href).href, mediaKey(path)]));

// PWA-02: cada versión se descarga completa desde la red. `cache: "reload"` evita guardar copias
// antiguas de la caché HTTP del navegador; si falla un archivo, la instalación falla entera y el
// teléfono sigue usando la versión anterior completa.
self.addEventListener("install", (event) => {
  event.waitUntil(
    saveMedia()
      .then(() => caches.open(CACHE_NAME))
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

// Lo que ya está guardado no se vuelve a pedir, así que una instalación cortada sigue donde se quedó. Si falta
// alguna, la instalación falla después de guardar las demás y el teléfono sigue con la versión anterior completa.
async function saveMedia() {
  const media = await caches.open(MEDIA_CACHE);
  const saved = new Set((await media.keys()).map((request) => request.url));
  const names = (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== MEDIA_CACHE);
  const older = await Promise.all(names.map((name) => caches.open(name)));
  const pending = Object.keys(MEDIA).filter((path) => !saved.has(mediaKey(path)));
  let failed = 0;
  const lane = async () => {
    for (let path = pending.pop(); path; path = pending.pop()) {
      try { await saveOne(path, media, older); } catch { failed += 1; }
    }
  };
  await Promise.all(Array.from({ length: 6 }, lane));
  if (failed) throw new Error(`Faltan ${failed} ilustraciones`);
}

// Hasta 1.17.0 las ilustraciones estaban en la caché de cada versión: si el contenido es el mismo, se copia.
// La huella también evita guardar para siempre una copia antigua o cortada que devuelva la red.
async function saveOne(path, media, older) {
  const save = async (response) => {
    const body = await response.arrayBuffer();
    if (await contentHash(body) !== MEDIA[path]) return false;
    await media.put(mediaKey(path), new Response(body, { headers: { "Content-Type": response.headers.get("Content-Type") || "application/octet-stream" } }));
    return true;
  };
  for (const cache of older) {
    const response = await cache.match(path);
    if (response && await save(response)) return;
  }
  const response = await fetch(new Request(mediaKey(path), { cache: "reload" }));
  if (!response.ok || !await save(response)) throw new Error(path);
}

async function contentHash(body) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

// PWA-01: solo se borran versiones anteriores de Sterk, no otras cachés del mismo origen. De las ilustraciones
// se quitan las que esta versión ya no usa.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== MEDIA_CACHE).map((key) => caches.delete(key))))
      .then(cleanMedia)
      .then(() => self.clients.claim()),
  );
});

async function cleanMedia() {
  const media = await caches.open(MEDIA_CACHE);
  const current = new Set(MEDIA_KEYS.values());
  await Promise.all((await media.keys()).filter((request) => !current.has(request.url)).map((request) => media.delete(request)));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(respond(request));
});

// Todo sale de la caché de esta versión, nunca de la de otra: así HTML, módulos y estilos siempre
// pertenecen a la misma versión. Las ilustraciones salen de la caché común, con la huella que pide esta
// versión. Lo que no forma parte de la app se pide a la red sin guardarlo.
async function respond(request) {
  const cache = await caches.open(CACHE_NAME);
  const navigation = request.mode === "navigate";
  const media = MEDIA_KEYS.get(request.url);
  const cached = media ? await (await caches.open(MEDIA_CACHE)).match(media) : await cache.match(request, { ignoreSearch: navigation });
  if (cached) return request.headers?.get("range") ? partial(cached, request.headers.get("range")) : cached;
  try {
    return await fetch(request);
  } catch {
    // Sin conexión, una navegación abre la app guardada; un recurso nunca se sustituye por HTML.
    const shell = navigation ? await cache.match("./index.html") : null;
    return shell || Response.error();
  }
}

// Safari pide los vídeos por rangos (Range: bytes=0-1, luego el resto) y no reproduce uno al que se le
// responde con el archivo entero (200). Desde la caché se responde con el trozo pedido (206).
async function partial(response, range) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  const body = await response.arrayBuffer();
  const size = body.byteLength;
  if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "application/octet-stream",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}
