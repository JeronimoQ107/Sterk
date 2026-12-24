// La versión debe coincidir con package.json y con APP_VERSION (src/version.js); tests/service-worker.test.mjs lo comprueba.
// Cambiar este archivo es lo que hace que el iPhone descargue una versión nueva.
const CACHE_PREFIX = "sterk-";
const CACHE_NAME = "sterk-v1-17-0";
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
  "./assets/exercises/pec-deck.webp",
  "./assets/exercises/barbell-squat.webp",
  "./assets/exercises/barbell-squat-claro.mp4",
  "./assets/exercises/barbell-squat-oscuro.mp4",
  "./assets/exercises/bench-press.webp",
  "./assets/exercises/bench-press-claro.mp4",
  "./assets/exercises/bench-press-oscuro.mp4",
  "./assets/exercises/romanian-deadlift.webp",
  "./assets/exercises/romanian-deadlift-claro.mp4",
  "./assets/exercises/romanian-deadlift-oscuro.mp4",
  "./assets/exercises/leg-extension.webp",
  "./assets/exercises/leg-extension-claro.mp4",
  "./assets/exercises/leg-extension-oscuro.mp4",
  "./assets/exercises/lat-pulldown.webp",
  "./assets/exercises/lat-pulldown-claro.mp4",
  "./assets/exercises/lat-pulldown-oscuro.mp4",
  "./assets/exercises/t-bar-row.webp",
  "./assets/exercises/t-bar-row-claro.mp4",
  "./assets/exercises/t-bar-row-oscuro.mp4",
  "./assets/exercises/overhead-triceps-extension.webp",
  "./assets/exercises/overhead-triceps-extension-claro.mp4",
  "./assets/exercises/overhead-triceps-extension-oscuro.mp4",
  "./assets/exercises/shoulder-press.webp",
  "./assets/exercises/shoulder-press-claro.mp4",
  "./assets/exercises/shoulder-press-oscuro.mp4",
  "./assets/exercises/biceps-curl.webp",
  "./assets/exercises/biceps-curl-claro.mp4",
  "./assets/exercises/biceps-curl-oscuro.mp4",
  "./assets/exercises/barbell-row.webp",
  "./assets/exercises/barbell-row-claro.mp4",
  "./assets/exercises/barbell-row-oscuro.mp4",
  "./assets/exercises/pull-up.webp",
  "./assets/exercises/pull-up-claro.mp4",
  "./assets/exercises/pull-up-oscuro.mp4",
  "./assets/exercises/leg-press.webp",
  "./assets/exercises/leg-press-claro.mp4",
  "./assets/exercises/leg-press-oscuro.mp4",
  "./assets/exercises/incline-press.webp",
  "./assets/exercises/incline-press-claro.mp4",
  "./assets/exercises/incline-press-oscuro.mp4",
  "./assets/exercises/seated-row.webp",
  "./assets/exercises/seated-row-claro.mp4",
  "./assets/exercises/seated-row-oscuro.mp4",
  "./assets/exercises/rear-delt-fly.webp",
  "./assets/exercises/rear-delt-fly-claro.mp4",
  "./assets/exercises/rear-delt-fly-oscuro.mp4",
  "./assets/exercises/power-squat.webp",
  "./assets/exercises/power-squat-claro.mp4",
  "./assets/exercises/power-squat-oscuro.mp4",
  "./assets/exercises/bayesian-curl.webp",
  "./assets/exercises/bayesian-curl-claro.mp4",
  "./assets/exercises/bayesian-curl-oscuro.mp4",
  "./assets/exercises/hammer-curl.webp",
  "./assets/exercises/hammer-curl-claro.mp4",
  "./assets/exercises/hammer-curl-oscuro.mp4",
  "./assets/exercises/preacher-curl.webp",
  "./assets/exercises/preacher-curl-claro.mp4",
  "./assets/exercises/preacher-curl-oscuro.mp4",
  "./assets/exercises/incline-dumbbell-curl.webp",
  "./assets/exercises/incline-dumbbell-curl-claro.mp4",
  "./assets/exercises/incline-dumbbell-curl-oscuro.mp4",
  "./assets/exercises/cable-curl.webp",
  "./assets/exercises/cable-curl-claro.mp4",
  "./assets/exercises/cable-curl-oscuro.mp4",
  "./assets/exercises/concentration-curl.webp",
  "./assets/exercises/concentration-curl-claro.mp4",
  "./assets/exercises/concentration-curl-oscuro.mp4",
  "./assets/exercises/ez-bar-curl.webp",
  "./assets/exercises/ez-bar-curl-claro.mp4",
  "./assets/exercises/ez-bar-curl-oscuro.mp4",
  "./assets/exercises/wrist-curl.webp",
  "./assets/exercises/wrist-curl-claro.mp4",
  "./assets/exercises/wrist-curl-oscuro.mp4",
  "./assets/exercises/reverse-wrist-curl.webp",
  "./assets/exercises/reverse-wrist-curl-claro.mp4",
  "./assets/exercises/reverse-wrist-curl-oscuro.mp4",
  "./assets/exercises/reverse-curl.webp",
  "./assets/exercises/reverse-curl-claro.mp4",
  "./assets/exercises/reverse-curl-oscuro.mp4",
  "./assets/exercises/dumbbell-bench-press.webp",
  "./assets/exercises/dumbbell-bench-press-claro.mp4",
  "./assets/exercises/dumbbell-bench-press-oscuro.mp4",
  "./assets/exercises/incline-dumbbell-press.webp",
  "./assets/exercises/incline-dumbbell-press-claro.mp4",
  "./assets/exercises/incline-dumbbell-press-oscuro.mp4",
  "./assets/exercises/chest-press-machine.webp",
  "./assets/exercises/chest-press-machine-claro.mp4",
  "./assets/exercises/chest-press-machine-oscuro.mp4",
  "./assets/exercises/cable-fly.webp",
  "./assets/exercises/cable-fly-claro.mp4",
  "./assets/exercises/cable-fly-oscuro.mp4",
  "./assets/exercises/pec-deck-claro.mp4",
  "./assets/exercises/pec-deck-oscuro.mp4",
  "./assets/exercises/push-up.webp",
  "./assets/exercises/push-up-claro.mp4",
  "./assets/exercises/push-up-oscuro.mp4",
  "./assets/exercises/chest-dip.webp",
  "./assets/exercises/chest-dip-claro.mp4",
  "./assets/exercises/chest-dip-oscuro.mp4",
  "./assets/exercises/lateral-raise.webp",
  "./assets/exercises/lateral-raise-claro.mp4",
  "./assets/exercises/lateral-raise-oscuro.mp4",
  "./assets/exercises/cable-lateral-raise.webp",
  "./assets/exercises/cable-lateral-raise-claro.mp4",
  "./assets/exercises/cable-lateral-raise-oscuro.mp4",
  "./assets/exercises/front-raise.webp",
  "./assets/exercises/front-raise-claro.mp4",
  "./assets/exercises/front-raise-oscuro.mp4",
  "./assets/exercises/arnold-press.webp",
  "./assets/exercises/arnold-press-claro.mp4",
  "./assets/exercises/arnold-press-oscuro.mp4",
  "./assets/exercises/face-pull.webp",
  "./assets/exercises/face-pull-claro.mp4",
  "./assets/exercises/face-pull-oscuro.mp4",
  "./assets/exercises/reverse-pec-deck.webp",
  "./assets/exercises/reverse-pec-deck-claro.mp4",
  "./assets/exercises/reverse-pec-deck-oscuro.mp4",
  "./assets/exercises/triceps-pushdown.webp",
  "./assets/exercises/triceps-pushdown-claro.mp4",
  "./assets/exercises/triceps-pushdown-oscuro.mp4",
  "./assets/exercises/skull-crusher.webp",
  "./assets/exercises/skull-crusher-claro.mp4",
  "./assets/exercises/skull-crusher-oscuro.mp4",
  "./assets/exercises/triceps-kickback.webp",
  "./assets/exercises/triceps-kickback-claro.mp4",
  "./assets/exercises/triceps-kickback-oscuro.mp4",
  "./assets/exercises/chin-up.webp",
  "./assets/exercises/chin-up-claro.mp4",
  "./assets/exercises/chin-up-oscuro.mp4",
  "./assets/exercises/single-arm-dumbbell-row.webp",
  "./assets/exercises/single-arm-dumbbell-row-claro.mp4",
  "./assets/exercises/single-arm-dumbbell-row-oscuro.mp4",
  "./assets/exercises/chest-supported-row.webp",
  "./assets/exercises/chest-supported-row-claro.mp4",
  "./assets/exercises/chest-supported-row-oscuro.mp4",
  "./assets/exercises/straight-arm-pulldown.webp",
  "./assets/exercises/straight-arm-pulldown-claro.mp4",
  "./assets/exercises/straight-arm-pulldown-oscuro.mp4",
  "./assets/exercises/hack-squat.webp",
  "./assets/exercises/hack-squat-claro.mp4",
  "./assets/exercises/hack-squat-oscuro.mp4",
  "./assets/exercises/bulgarian-split-squat.webp",
  "./assets/exercises/bulgarian-split-squat-claro.mp4",
  "./assets/exercises/bulgarian-split-squat-oscuro.mp4",
  "./assets/exercises/lunge.webp",
  "./assets/exercises/lunge-claro.mp4",
  "./assets/exercises/lunge-oscuro.mp4",
  "./assets/exercises/goblet-squat.webp",
  "./assets/exercises/goblet-squat-claro.mp4",
  "./assets/exercises/goblet-squat-oscuro.mp4",
  "./assets/exercises/seated-leg-curl.webp",
  "./assets/exercises/seated-leg-curl-claro.mp4",
  "./assets/exercises/seated-leg-curl-oscuro.mp4",
  "./assets/exercises/lying-leg-curl.webp",
  "./assets/exercises/lying-leg-curl-claro.mp4",
  "./assets/exercises/lying-leg-curl-oscuro.mp4",
  "./assets/exercises/hip-thrust.webp",
  "./assets/exercises/hip-thrust-claro.mp4",
  "./assets/exercises/hip-thrust-oscuro.mp4",
  "./assets/exercises/cable-kickback.webp",
  "./assets/exercises/cable-kickback-claro.mp4",
  "./assets/exercises/cable-kickback-oscuro.mp4",
  "./assets/exercises/hip-abduction.webp",
  "./assets/exercises/hip-abduction-claro.mp4",
  "./assets/exercises/hip-abduction-oscuro.mp4",
  "./assets/exercises/seated-calf-raise.webp",
  "./assets/exercises/seated-calf-raise-claro.mp4",
  "./assets/exercises/seated-calf-raise-oscuro.mp4",
  "./assets/exercises/standing-calf-raise.webp",
  "./assets/exercises/standing-calf-raise-claro.mp4",
  "./assets/exercises/standing-calf-raise-oscuro.mp4",
];

// PWA-02: cada versión se descarga completa desde la red. `cache: "reload"` evita guardar copias
// antiguas de la caché HTTP del navegador; si falla un archivo, la instalación falla entera y el
// teléfono sigue usando la versión anterior completa.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

// PWA-01: solo se borran versiones anteriores de Sterk, no otras cachés del mismo origen.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(respond(request));
});

// Todo sale de la caché de esta versión, nunca de la de otra: así HTML, módulos y estilos siempre
// pertenecen a la misma versión. Lo que no forma parte de la app se pide a la red sin guardarlo.
async function respond(request) {
  const cache = await caches.open(CACHE_NAME);
  const navigation = request.mode === "navigate";
  const cached = await cache.match(request, { ignoreSearch: navigation });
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
