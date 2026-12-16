/**
 * Servidor Nubento (sin framework): API de avisos + estáticos del build.
 *   GET /api/warnings  → WarningsResponse (gzip/brotli, ETag)
 *   GET /api/health
 *   GET /api/lugar?lat=&lon= → departamento/provincia del punto (límites IGN), sin registro
 *   resto              → dist/ (solo si existe; en dev lo sirve Vite)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { brotliCompress, brotliCompressSync, gzip, gzipSync, constants as zc } from 'node:zlib';
import { promisify } from 'node:util';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
import { extname, join, normalize, resolve } from 'node:path';
import type { WarningsResponse } from '../shared/warnings.ts';
import { httpFetcher, startSmnPolling, type Fetcher } from './providers/smn/index.ts';
import { fixtureFetcher } from './test/fixture-fetcher.ts';
import { placeAt } from './geo/zonas.ts';

const PORT = Number(process.env.PORT ?? 8787);
const DIST = resolve(import.meta.dirname, '../dist');

// Modo simulación (solo desarrollo): NUBENTO_FIXTURES=acp inyecta un ACP de ejemplo
// claramente marcado como [SIMULACIÓN]. Nunca activarlo en producción.
const fixtures = process.env.NUBENTO_FIXTURES;
const fetcher: Fetcher = fixtures ? fixtureFetcher(fixtures, httpFetcher) : httpFetcher;

interface Snapshot {
  json: string;
  gz: Buffer;
  br: Buffer;
  etag: string;
}
let snap: Snapshot | null = null;

const feeds = startSmnPolling(rebuild, fetcher);

function rebuild() {
  // No publicar un snapshot parcial: esperar a que cada feed haya terminado su primer intento.
  if (!feeds.every((f) => f.status.lastSuccess || f.status.error)) return;
  // ACP primero: son los más urgentes y se dibujan arriba.
  const features = feeds.flatMap((f) => f.features).map((f, i) => ({ ...f, id: i }));
  const body: WarningsResponse = {
    generatedAt: new Date().toISOString(),
    license: 'Avisos: Servicio Meteorológico Nacional (SMN) de Argentina, CC BY 4.0',
    sources: feeds.map((f) => f.status),
    data: { type: 'FeatureCollection', features },
  };
  const json = JSON.stringify(body);
  const etag = '"' + createHash('sha1').update(json).digest('base64url').slice(0, 20) + '"';
  snap = { json, gz: gzipSync(json), br: brotli(json), etag };
}

const brotli = (s: string) => brotliCompressSync(s, { params: { [zc.BROTLI_PARAM_QUALITY]: 6 } });

function sendWarnings(req: IncomingMessage, res: ServerResponse) {
  if (!snap) {
    res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '3' });
    res.end('{"error":"cargando"}');
    return;
  }
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'public, max-age=30',
    etag: snap.etag,
    vary: 'accept-encoding',
  };
  if (req.headers['if-none-match'] === snap.etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const ae = String(req.headers['accept-encoding'] ?? '');
  if (ae.includes('br')) {
    res.writeHead(200, { ...headers, 'content-encoding': 'br' });
    res.end(snap.br);
  } else if (ae.includes('gzip')) {
    res.writeHead(200, { ...headers, 'content-encoding': 'gzip' });
    res.end(snap.gz);
  } else {
    res.writeHead(200, headers);
    res.end(snap.json);
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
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
    // Asíncrono (pool de hilos de libuv): brotli 11 sobre MapLibre tarda segundos y no debe bloquear el event loop.
    p = readFile(file).then(async (d) => {
      const [br, gz] = await Promise.all([brotliAsync(d, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }), gzipAsync(d, { level: 9 })]);
      return { br, gz };
    });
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
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/api/warnings') return sendWarnings(req, res);
  if (path === '/api/lugar') {
    // Se redondea a ~1 km: alcanza para nombrar el departamento y no se guarda ni se registra.
    const q = new URL(req.url ?? '', 'http://x').searchParams;
    const lat = Math.round(Number(q.get('lat')) * 100) / 100;
    const lon = Math.round(Number(q.get('lon')) * 100) / 100;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || q.get('lat') === null || q.get('lon') === null) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end('{"error":"lat/lon inválidos"}');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=86400' });
    res.end(JSON.stringify({ lugar: placeAt(lon, lat), fuente: 'Límites: IGN vía Georef (datos.gob.ar)' }));
    return;
  }
  if (path === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, sources: feeds.map((f) => f.status) }));
    return;
  }
  void sendStatic(req, res);
}).listen(PORT, () => {
  void warmStatic();
  console.log(`Nubento API en http://localhost:${PORT}${fixtures ? `  [FIXTURES: ${fixtures}]` : ''}`);
});
