# Servidor del asistente (IA-01, IA-02)

Un Cloudflare Worker pequeño que la app necesita para hablar con Claude sin llevar la clave dentro. Comprueba el código de acceso, elige el modelo, añade las instrucciones y pasa la respuesta tal como llega. No guarda preguntas ni entrenamientos.

| Archivo | Contenido |
| --- | --- |
| `src/index.js` | Acceso, límites, modelos y llamada a Claude con el SDK oficial. |
| `src/prompt.js` | Instrucciones del asistente, en libras o en kilogramos según lo que envíe la app (`unit`). |
| `src/tools.js` | Lo que puede proponer: un plan, cambios en el entrenamiento en curso o datos del perfil. El servidor no ejecuta nada; la app lo muestra y la persona decide. |
| `scripts/simulate.mjs` | Servidor local con respuestas simuladas. |
| `scripts/check.mjs` | Cinco preguntas a Claude de verdad con entrenamientos inventados, para comprobar que las propuestas llegan bien. **Gasta saldo**, unos centavos. |
| `wrangler.jsonc` | Configuración de Cloudflare. Sin secretos. |

| Tipo de pregunta | Modelo |
| --- | --- |
| `chat` (todo lo demás, también un entrenamiento suelto o un cambio en el que está en curso) | Claude Haiku 5.5 |
| `routine` (crear o cambiar una rutina) | Claude Sonnet 5.6 |

## Probar sin gastar

```powershell
npm --prefix server install
npm --prefix server test
npm --prefix server start
```

Con la app abierta en `http://127.0.0.1:8083` (`npm start` en la carpeta principal), activa el asistente en Ajustes con el código que muestra la terminal. Las respuestas son textos fijos que se anuncian como simulados. Escribir «sin saldo», «saturado», «sin clave», «rechaza», «cortada» o «se cae» en la pregunta provoca ese fallo; «rutina», «entrenamiento», «ocupada» o «recuerda» provocan una propuesta.

## Comprobar con Claude de verdad

Después de publicar un cambio en las instrucciones, las herramientas o los modelos:

```powershell
npm --prefix server run check
```

Pide el código de acceso sin mostrarlo, usa entrenamientos inventados y guarda las respuestas en `server/prueba-real.md`, que no se sube al repositorio.

## Ponerlo en marcha

Las cuentas, la clave y el saldo los gestiona quien paga: nunca van en el repositorio ni en un chat.

El servidor está publicado en `https://sterk-assistant.sterk-assistant.workers.dev` desde el 2026-12-23. Los pasos de abajo ya están hechos; quedan como referencia para rehacerlo o cambiar la clave.

1. En [platform.claude.com](https://platform.claude.com), crea la cuenta, añade saldo y crea una clave de API. Pon un límite de gasto mensual y deja desactivada la recarga automática. Los planes Max, Ultra y Team de Claude incluyen crédito mensual para la API: se reclama en claude.ai, en Ajustes → Facturación.
2. Crea una cuenta gratuita en [Cloudflare](https://dash.cloudflare.com/sign-up).
3. En `wrangler.jsonc`, cambia `ALLOWED_ORIGINS` por la dirección donde está publicada Sterk, sin barra final ni ruta: `https://ejemplo.com`.
4. Desde la carpeta principal, inicia sesión y publica. El último comando muestra la dirección del servidor:

   ```powershell
   npm --prefix server run wrangler login
   ```

   ```powershell
   npm --prefix server run deploy
   ```

5. Genera un código de acceso largo y guárdalo junto con la clave. Cada comando pide el valor y no lo muestra:

   ```powershell
   node -e "console.log(crypto.randomUUID())"
   ```

   ```powershell
   npm --prefix server run wrangler secret put ANTHROPIC_API_KEY
   ```

   ```powershell
   npm --prefix server run wrangler secret put ACCESS_CODE
   ```

6. Escribe la dirección del servidor en `PUBLISHED_URL`, en `src/assistant-client.js`, sube la versión de la app y publícala.
7. En el iPhone, Ajustes → Activar asistente, y escribe el código.

Mientras falten la clave o el código, el servidor rechaza todas las preguntas. Para quitar el acceso a todos, cambia `ACCESS_CODE`.
