// Prueba local sin cuentas, sin clave y sin gastar saldo: ejecuta el servidor de verdad (src/index.js y el SDK) contra
// una imitación de la API de Claude que responde textos fijos. Uso: npm start dentro de server/, con la app en el puerto 8083.
import http from "node:http";
import { Readable } from "node:stream";
import { handle } from "../src/index.js";
import { simulatedClaude } from "./simulated-claude.mjs";

const PORT = 8084;
const env = { ANTHROPIC_API_KEY: "clave-simulada", ACCESS_CODE: "codigo-de-prueba-local", ALLOWED_ORIGINS: "http://127.0.0.1:8083,http://localhost:8083" };

http.createServer(async (req, res) => {
  const request = new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, ...(req.method === "POST" ? { body: Readable.toWeb(req), duplex: "half" } : {}) });
  const response = await handle(request, env, { fetch: simulatedClaude({ delay: 45 }) });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) return res.end();
  const body = Readable.fromWeb(response.body);
  res.on("close", () => body.destroy());
  body.on("error", () => res.end()).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`Asistente simulado: http://127.0.0.1:${PORT} · código de acceso: ${env.ACCESS_CODE}`));
