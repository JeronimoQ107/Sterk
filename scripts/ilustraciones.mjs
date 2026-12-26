// Escribe en service-worker.js la lista de ilustraciones con la huella de cada archivo (PWA-03).
// Ejecutar con `npm run ilustraciones` después de añadir, cambiar o quitar algo de assets/exercises/.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const folder = new URL('assets/exercises/', root);
const worker = new URL('service-worker.js', root);

// Los 16 primeros caracteres del SHA-256: los mismos que calcula el service worker.
export const mediaHash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
export const mediaList = () => Object.fromEntries(fs.readdirSync(folder).sort().map((file) => [`./assets/exercises/${file}`, mediaHash(new URL(file, folder))]));

if (process.argv[1]?.endsWith('ilustraciones.mjs')) {
  const source = fs.readFileSync(worker, 'utf8');
  const list = mediaList();
  const rows = Object.entries(list).map(([path, hash]) => `  "${path}": "${hash}",`).join('\n');
  const next = source.replace(/const MEDIA = \{[\s\S]*?\};/, () => `const MEDIA = {\n${rows}\n};`);
  fs.writeFileSync(worker, next);
  console.log(`${Object.keys(list).length} ilustraciones${next === source ? ', sin cambios' : ' actualizadas en service-worker.js'}`);
}
