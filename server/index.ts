/**
 * Servidor Nubento (sin framework): la API (server/api.ts) + estáticos del build.
 *   /api/*  → ver server/api.ts (JSON comprimido con brotli/gzip si el navegador acepta)
 *   resto   → dist/ (solo si existe; en dev lo sirve Vite)
 */
import { once } from 'node:events';
import { correoDelEntorno } from './comunidad/correo.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { brotliCompress, brotliCompressSync, gzip, gzipSync, constants as zc } from 'node:zlib';
import { promisify } from 'node:util';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
import { extname, join, normalize, resolve } from 'node:path';
import { httpFetcher, type Fetcher } from './providers/smn/index.ts';
import { fixtureFetcher } from './test/fixture-fetcher.ts';
import { riosFetcher } from './providers/rios/index.ts';
import { bajarHttp } from './providers/estaciones/comun.ts';
import { createApi } from './api.ts';
import { createMedidor } from './medidor.ts';
import { archivoDatos, discoFile, textFileFromEnv } from './github-file.ts';
import { ModelStore } from './providers/modelos/index.ts';
import { Sinoptica } from './providers/sinoptica/index.ts';
import { VientosSat } from './providers/goes/vientos.ts';
import { abiProcess } from './providers/goes/index.ts';
import { httpGlm } from './providers/glm/index.ts';
import { runInChild } from './providers/modelos/correr.ts';
import { runFile } from './providers/modelos/guardado.ts';
import { ecmwf, gfs, httpNet, icon } from './providers/modelos/fuentes.ts';

const PORT = Number(process.env.PORT ?? 8787);
const DIST = resolve(import.meta.dirname, '../dist');

// Modo simulación (solo desarrollo): NUBENTO_FIXTURES=acp inyecta un ACP de ejemplo
// claramente marcado como [SIMULACIÓN]. Nunca activarlo en producción.
const fixtures = process.env.NUBENTO_FIXTURES;
const fetcher: Fetcher = fixtures ? fixtureFetcher(fixtures, httpFetcher) : httpFetcher;

// Respaldo de grupos del SMN publicados con error: en el disco del servidor (en Render, en GitHub).
const medidor = createMedidor({ file: archivoDatos('servidor/dias.json'), datos: process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos') });
const api = createApi({ fetcher, medidor, vecinos: fixtures ? null : httpFetcher, rios: fixtures ? null : riosFetcher,
  estaciones: fixtures ? null : { bajar: bajarHttp,
    // Historial de las estaciones (no va a git).
    dir: process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos/estaciones') },
  sondeos: fixtures ? null : { archivo: resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos/estaciones'), 'sondeos.json') },
  // Cuentas, gente en el mapa y chat (server/comunidad). En el disco del servidor, nunca en GitHub. Se prende con deploy/correo.sh.
  comunidad: fixtures ? null : { dir: resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos'), 'comunidad'), correo: correoDelEntorno(), segura: (process.env.NUBENTO_URL ?? '').startsWith('https:'),
    // Por ahora solo cuentas. Con NUBENTO_COMUNIDAD=si vuelven el chat y la gente en el mapa.
    social: process.env.NUBENTO_COMUNIDAD === 'si' },
  // Nubi consulta a NASA y AEMET (server/fuentes.ts). NUBENTO_FUENTES=no lo apaga.
  fuentes: fixtures || process.env.NUBENTO_FUENTES === 'no' ? undefined : fetch,
  // Búsqueda de Nubi en Wikipedia: apagada salvo que se prenda con deploy/wikipedia.sh.
  enciclopedia: process.env.NUBENTO_WIKIPEDIA === 'si' ? fetch : undefined,
  // Historia de la lluvia estimada (24 h, ~20 MB; no va a git).
  lluvia: { dir: resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos/estaciones'), 'lluvia') },
  // Últimas 24 h de nubes, tormentas y rayos (~60 MB; no va a git).
  historia: fixtures ? null : resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos'), 'historia'),
  polling: true, respaldo: fixtures ? null : archivoDatos('smn/respaldo.json'),
  // Pronóstico de tormentas de los modelos (en segundo plano). Sin datos de prueba: se apaga con fixtures.
  modelos: fixtures
    ? null
    : new ModelStore([ecmwf(httpNet()), gfs(httpNet()), icon(httpNet())], (m) => console.log(m), runInChild, (id) => runFile(process.env.RENDER_EXTERNAL_URL ? textFileFromEnv(`modelos/${id}.bin`) : discoFile(resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos'), 'modelos', `${id}.bin`), textFileFromEnv(`modelos/${id}.bin`)))),
  // Carta sinóptica (frentes, presión y chorro) con el ECMWF, en segundo plano.
  sinoptica: fixtures ? null : new Sinoptica(resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos'), 'sinoptica.json'), (m) => console.log(m)),
  // Vientos medidos por el GOES-19: 24 h, ~10 MB en el disco.
  vientos: fixtures ? null : new VientosSat(httpGlm(), abiProcess().dmw, resolve(process.env.NUBENTO_DATOS || resolve(import.meta.dirname, '../datos'), 'vientos'), (m) => console.log(m)),
  // Notificaciones al celu. El secreto: NUBENTO_PUSH_SECRETO o, si no está, uno de los que ya tiene el servidor.
  push: {
    file: archivoDatos('avisos/suscripciones.bin', true),
    secret: process.env.NUBENTO_PUSH_SECRETO || process.env.NUBENTO_GH_TOKEN || process.env.NUBENTO_PRIV_CLAVE,
    // Dirección pública de la página (NUBENTO_URL en el VPS; Render la pone sola).
    url: process.env.NUBENTO_URL || process.env.RENDER_EXTERNAL_URL || 'https://nubento.onrender.com',
    // Solo en Render: se visita a sí mismo para que el plan gratis no lo duerma. En el VPS no hace falta.
    selfUrl: process.env.RENDER_EXTERNAL_URL,
  },
});

const brotli = (b: Uint8Array) => brotliCompressSync(b, { params: { [zc.BROTLI_PARAM_QUALITY]: 6 } });

// Respuestas con ETag (avisos): se comprimen una vez por versión.
/** Lo comprimido de la versión vigente de cada respuesta con etag, por formato (se comprime solo el que se pide). */
const etagRoute = new Map<string, string>();
const etagCache = new Map<string, { br?: Buffer; gz?: Buffer }>();

/** Pasa un pedido de Node a la API estándar y escribe la respuesta, comprimiendo JSON. */
async function sendApi(req: IncomingMessage, res: ServerResponse) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  let reqBody: string | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // Solo el editor de alertas manda cuerpo (una lista de alertas): con 512 KB sobra.
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) {
      size += c.length;
      if (size > 512_000) {
        res.writeHead(413, { 'content-type': 'application/json' }).end('{"error":"Demasiado grande"}');
        return true;
      }
      chunks.push(c);
    }
    reqBody = Buffer.concat(chunks).toString("utf8");
  }
  const r = await api.handle(new Request(`http://localhost${req.url ?? '/'}`, { method: req.method, headers, body: reqBody }));
  if (!r) return false;
  const out: Record<string, string> = {};
  r.headers.forEach((v, k) => {
    if (!k.startsWith('netlify-')) out[k] = v;
  });
  // En vivo (comunidad): se va mandando a medida que llega, sin juntar ni comprimir.
  if (r.body && out['content-type']?.startsWith('text/event-stream')) {
    res.writeHead(r.status, out);
    const l = r.body.getReader();
    res.on('close', () => void l.cancel().catch(() => {}));
    for (;;) {
      const { done, value } = await l.read().catch(() => ({ done: true as const, value: undefined }));
      if (done || res.destroyed) break;
      if (!res.write(value)) await Promise.race([once(res, 'drain'), once(res, 'close')]).catch(() => {});
    }
    res.end();
    return true;
  }
  const body = r.body ? new Uint8Array(await r.arrayBuffer()) : null;
  const ae = String(req.headers['accept-encoding'] ?? '');
  const enc = ae.includes('br') ? 'br' : ae.includes('gzip') ? 'gzip' : null;
  if (body && enc && body.length > 1024 && (out['content-type'] ?? '').startsWith('application/json')) {
    const etag = out.etag;
    let c = etag ? etagCache.get(etag) : undefined;
    if (!c) {
      c = {};
      if (etag) {
        // Solo interesa la versión vigente de cada respuesta (por ruta, sin el query).
        const route = (req.url ?? '').split('?')[0];
        const prev = etagRoute.get(route);
        if (prev && prev !== etag) etagCache.delete(prev);
        etagRoute.set(route, etag);
        etagCache.set(etag, c);
      }
    }
    const z = enc === 'br' ? (c.br ??= brotli(body)) : (c.gz ??= gzipSync(body));
    res.writeHead(r.status, { ...out, vary: 'accept-encoding', 'content-encoding': enc });
    res.end(z);
    return true;
  }
  res.writeHead(r.status, out);
  res.end(body ?? undefined);
  return true;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const COMPRESSIBLE = /^(text\/|application\/(json|manifest)|image\/svg)/;
// Los archivos de dist/ no cambian mientras corre el proceso: se comprimen una vez.
const zcache = new Map<string, Promise<{ br: Buffer; gz: Buffer }>>();
/** Comprime una vez por versión del archivo (ruta + mtime): un nuevo build no sirve contenido viejo. */
function compressed(file: string, mtimeMs: number) {
  const key = `${file}:${mtimeMs}`;
  let p = zcache.get(key);
  if (!p) {
    p = (async () => {
      // Lo normal: el build ya dejó .br y .gz al lado (scripts/precomprimir.ts). Solo sirven si son más nuevos que el original.
      try {
        const [sb, sg] = await Promise.all([stat(`${file}.br`), stat(`${file}.gz`)]);
        if (sb.mtimeMs >= mtimeMs && sg.mtimeMs >= mtimeMs) {
          const [br, gz] = await Promise.all([readFile(`${file}.br`), readFile(`${file}.gz`)]);
          return { br, gz };
        }
      } catch {
        /* no hay precomprimidos: se comprime acá */
      }
      // Asíncrono (pool de hilos de libuv): brotli 11 sobre MapLibre tarda segundos y no debe bloquear el event loop.
      const d = await readFile(file);
      const [br, gz] = await Promise.all([brotliAsync(d, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }), gzipAsync(d, { level: 9 })]);
      return { br, gz };
    })();
    zcache.set(key, p);
  }
  return p;
}

/** Precomprime dist/ al arrancar para que el primer visitante no pague la compresión. */
async function warmStatic() {
  try {
    const files = [join(DIST, 'index.html'), ...(await readdir(join(DIST, 'assets'))).map((f) => join(DIST, 'assets', f))];
    for (const f of files) if (COMPRESSIBLE.test(MIME[extname(f)] ?? '')) await compressed(f, (await stat(f)).mtimeMs);
  } catch {
    /* sin build: modo desarrollo */
  }
}

async function sendStatic(req: IncomingMessage, res: ServerResponse) {
  const urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  let file = normalize(join(DIST, urlPath));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
  } catch {
    // Fallback SPA solo para rutas "de página"; un asset inexistente es 404.
    if (extname(urlPath)) {
      res.writeHead(404).end();
      return;
    }
    file = join(DIST, 'index.html');
  }
  try {
    const st = await stat(file);
    const type = MIME[extname(file)] ?? 'application/octet-stream';
    const immutable = file.includes(`${DIST}/assets/`);
    const headers: Record<string, string> = {
      'content-type': type,
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      vary: 'accept-encoding',
    };
    const ae = String(req.headers['accept-encoding'] ?? '');
    if (COMPRESSIBLE.test(type) && (ae.includes('br') || ae.includes('gzip'))) {
      const c = await compressed(file, st.mtimeMs);
      const enc = ae.includes('br') ? 'br' : 'gzip';
      res.writeHead(200, { ...headers, 'content-encoding': enc });
      res.end(enc === 'br' ? c.br : c.gz);
      return;
    }
    res.writeHead(200, headers);
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end('No encontrado (¿corriste npm run build?)');
  }
}

createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0], t0 = performance.now();
  // Lo que queda abierto en vivo no se mide: tarda lo que la persona se queda.
  res.on('finish', () => !String(res.getHeader('content-type')).startsWith('text/event-stream') && medidor.anotar(performance.now() - t0, res.statusCode));
  if (path.startsWith('/api/')) {
    sendApi(req, res).catch((e) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: (e as Error).message }));
    });
    return;
  }
  void sendStatic(req, res);
}).listen(PORT, () => {
  void warmStatic();
  const modos = [fixtures && `FIXTURES: ${fixtures}`].filter(Boolean).join(' · ');
  console.log(`Nubento API en http://localhost:${PORT}${modos ? `  [${modos}]` : ''}`);
});
