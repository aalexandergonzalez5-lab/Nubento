/**
 * Relevamiento de la API de WebMet (OHMC). Se corre a mano desde una máquina que tenga acceso:
 *   node scripts/relevar-webmet.ts [codigo-radar]
 *
 * Por qué existe: desde el contenedor de desarrollo webmet.ohmc.ar responde 403 a todo
 * (ver docs/fuentes-webmet.md), así que no pudimos verificar la API. Este script hace los
 * pocos pedidos necesarios para confirmar o descartar lo que sabemos de código de terceros,
 * en secuencia y con pausa (no es un crawler), y guarda las respuestas reales en
 * server/test/fixtures/webmet/ para escribir el adaptador sobre datos verdaderos.
 *
 * Al terminar imprime un resumen. Hay que mandar el resumen y comitear la carpeta de fixtures.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Las variables de entorno solo sirven para probar el script contra un servidor local.
const SITE = process.env.WEBMET_SITE ?? 'https://webmet.ohmc.ar';
const API = `${SITE}/api/v1`;
const OUT = process.env.WEBMET_OUT ?? join(import.meta.dirname, '../server/test/fixtures/webmet');
const UA = 'Nubento/0.1 (relevamiento de la API; pocos pedidos, a mano)';
const PAUSA_MS = 700;
// Producto y paleta que usa familygw/chusmeteo con /frames. A confirmar. El visor hoy pide DBZH a /cogs.
const PRODUCTO = 'COLMAX';
const PALETA = 'OHMC_dBZ';

mkdirSync(OUT, { recursive: true });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Pedido {
  url: string;
  status: number | string;
  ms: number;
  bytes: number;
  headers: Record<string, string>;
  archivo?: string;
}
const pedidos: Pedido[] = [];
const notas: string[] = [];

/** Headers que dicen algo sobre caché, CORS, límites o formato. */
const HEADERS_UTILES = /^(access-control-.*|vary|content-type|content-length|content-encoding|cache-control|etag|last-modified|expires|age|access-control-allow-origin|retry-after|x-.*|.*rate.*|.*limit.*|server|cf-cache-status|link)$/i;

async function pedir(url: string, archivo?: string): Promise<{ status: number; body: Uint8Array; tipo: string } | null> {
  await dormir(PAUSA_MS);
  const t0 = performance.now();
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
    const body = new Uint8Array(await r.arrayBuffer());
    const headers: Record<string, string> = {};
    r.headers.forEach((v, k) => HEADERS_UTILES.test(k) && (headers[k] = v));
    const p: Pedido = { url, status: r.status, ms: Math.round(performance.now() - t0), bytes: body.length, headers };
    if (archivo && r.ok) {
      writeFileSync(join(OUT, archivo), body);
      p.archivo = archivo;
    }
    pedidos.push(p);
    console.log(`${r.status}  ${p.ms} ms  ${body.length} B  ${url}`);
    return { status: r.status, body, tipo: r.headers.get('content-type') ?? '' };
  } catch (e) {
    pedidos.push({ url, status: String(e), ms: Math.round(performance.now() - t0), bytes: 0, headers: {} });
    console.log(`ERROR ${url}: ${e}`);
    return null;
  }
}

const texto = (b: Uint8Array) => new TextDecoder().decode(b);
function json(r: { status: number; body: Uint8Array } | null): any {
  if (!r || r.status !== 200) return null;
  try {
    return JSON.parse(texto(r.body));
  } catch {
    return null;
  }
}

/** Lee la cabecera IHDR y los chunks de texto de un PNG (la georreferencia podría venir ahí). */
function infoPng(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) return { esPng: false };
  const chunks: string[] = [];
  const textos: Record<string, string> = {};
  let i = 8;
  while (i + 8 <= b.length) {
    const len = dv.getUint32(i);
    const tipo = texto(b.subarray(i + 4, i + 8));
    chunks.push(tipo);
    if (tipo === 'tEXt' || tipo === 'iTXt') {
      const d = texto(b.subarray(i + 8, i + 8 + len));
      const [k, ...v] = d.split('\0');
      textos[k] = v.join(' ').slice(0, 300);
    }
    i += 12 + len;
  }
  const tiposColor: Record<number, string> = { 0: 'gris', 2: 'RGB', 3: 'paleta', 4: 'gris+alfa', 6: 'RGBA' };
  return {
    esPng: true,
    ancho: dv.getUint32(16),
    alto: dv.getUint32(20),
    bits: b[24],
    color: tiposColor[b[25]] ?? b[25],
    chunks: [...new Set(chunks)],
    textos,
  };
}

// 1. El frontend del visor: de su JS sale la lista real de endpoints que usa.
const home = await pedir(`${SITE}/`, 'visor-index.html');
const rutas = new Set<string>();
if (home?.status === 200) {
  const html = texto(home.body);
  const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((m) => new URL(m[1], SITE).href);
  for (const s of scripts.filter((u) => new URL(u).host === new URL(SITE).host).slice(0, 8)) {
    const js = await pedir(s);
    if (!js || js.status !== 200) continue;
    const src = texto(js.body);
    // Literales que parecen rutas de API ("/radars", `/frames/${id}/image.png`, "/api/v1/...").
    for (const m of src.matchAll(/["'`](\/(?:api\/v\d+\/)?[a-z_][a-z0-9_\-]*(?:\/(?:\$\{[^}]{1,40}\}|[a-z0-9_.\-]+))*\/?(?:\?[^"'`\s]{0,80})?)["'`]/gi)) {
      // Los PNG de la API (image.png) sí interesan; los estáticos del visor no.
      const estatico = /\.(css|svg|png|jpg|woff2?|ico)$/.test(m[1]) && !/\$\{|\/api\//.test(m[1]);
      if (m[1].length < 80 && !estatico) rutas.add(m[1]);
    }
  }
  if (!scripts.length) notas.push('El HTML del visor no tiene <script src>: revisar visor-index.html a mano.');
}

// 2. ¿Hay documentación de la API? (FastAPI y similares la publican en estas rutas.)
let openapi: any = null;
for (const p of ['/openapi.json', '/docs', '/redoc']) {
  const r = await pedir(`${API}${p}`, p === '/openapi.json' ? 'openapi.json' : undefined);
  if (p === '/openapi.json') openapi = json(r);
}
if (openapi?.paths) notas.push(`OpenAPI publicado: ${Object.keys(openapi.paths).length} rutas (ver openapi.json).`);

// 3. Radares.
const radares = json(await pedir(`${API}/radars?active_only=true`, 'radars.json'));
const lista: any[] = radares?.radars ?? (Array.isArray(radares) ? radares : []);
const codigo = process.argv[2] ?? lista[0]?.code ?? lista[0]?.radar_code ?? 'RMA1';

// 4. Cuadros del radar elegido.
// 4a. /cogs y /cogs/latest: lo que pide el visor hoy (URLs copiadas del navegador, 16/12/2026).
const filtroCogs = (extra: Record<string, string> = {}) => {
  const q = new URLSearchParams({ radar_code: codigo, product_key: 'DBZH', strategy: '0315', ...extra });
  q.append('vol_nr', '01');
  q.append('vol_nr', '02');
  return q;
};
const hasta = new Date();
const desde = new Date(hasta.getTime() - 90 * 60_000);
const cogs = json(
  await pedir(
    `${API}/cogs?${filtroCogs({ page_size: '100', start_time: desde.toISOString(), end_time: hasta.toISOString() })}`,
    `cogs-${codigo}.json`,
  ),
);
await pedir(`${API}/cogs/latest?${filtroCogs()}`, `cogs-latest-${codigo}.json`);
// 4b. /frames con COLMAX: lo que usa familygw/chusmeteo. ¿Sigue existiendo?
const qs = new URLSearchParams({ radar_code: codigo, product_key: PRODUCTO, page_size: '24' });
const frames = json(await pedir(`${API}/frames?${qs}`, `frames-${codigo}.json`));

const aLista = (r: any): any[] => r?.cogs ?? r?.frames ?? r?.items ?? r?.results ?? r?.data ?? (Array.isArray(r) ? r : []);
const listaCogs = aLista(cogs);
const listaFrames = listaCogs.length ? listaCogs : aLista(frames);
if (!listaCogs.length) notas.push('/cogs no devolvió una lista reconocible: revisar cogs-*.json a mano.');

// 5. Paleta (para los dos productos conocidos).
await pedir(`${API}/colormap/info/DBZH?colormap=${PALETA}`, 'colormap-info-DBZH.json');
await pedir(`${API}/colormap/info/${PRODUCTO}?colormap=${PALETA}`, 'colormap-info.json');

// 6. Un cuadro: metadatos e imagen con dos escalas distintas (para ver qué hacen vmin/vmax).
const hora = (f: any) => String(f.observation_time ?? f.time ?? f.timestamp ?? f.datetime ?? '');
let png: ReturnType<typeof infoPng> | null = null;
const ultimo = [...listaFrames].sort((a, b) => hora(b).localeCompare(hora(a)))[0];
if (ultimo?.id != null) {
  await pedir(`${API}/cogs/${ultimo.id}`, `cog-${ultimo.id}.json`);
  const img = await pedir(`${API}/frames/${ultimo.id}/image.png?colormap=${PALETA}&vmin=-30&vmax=70`, `frame-${ultimo.id}-m30-70.png`);
  if (img?.status === 200) png = infoPng(img.body);
  await pedir(`${API}/frames/${ultimo.id}/image.png?colormap=${PALETA}&vmin=10&vmax=60`, `frame-${ultimo.id}-10-60.png`);
  // Sin parámetros: ¿son obligatorios?
  await pedir(`${API}/frames/${ultimo.id}/image.png`);
  // Tiles XYZ (campo tile_url de /cogs/latest). Pedimos el tile que contiene el centro del radar en z=7 y z=9,
  // y miramos el header access-control-allow-origin: si falta, el navegador no puede usarlos directo en MapLibre.
  const b = ultimo.bbox;
  if (ultimo.tile_url && b) {
    const lat = (b.min_lat + b.max_lat) / 2;
    const lon = (b.min_lon + b.max_lon) / 2;
    for (const z of [7, 9]) {
      const n = 2 ** z;
      const x = Math.floor(((lon + 180) / 360) * n);
      const y = Math.floor(((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n);
      const ruta = String(ultimo.tile_url).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const t = await pedir(new URL(ruta, SITE).href, `tile-${ultimo.id}-${z}-${x}-${y}.png`);
      if (t?.status === 200 && z === 7) notas.push(`Tile z7: ${JSON.stringify(infoPng(t.body))}`);
    }
  }
}

// 7. Resumen.
const tiempos = listaFrames
  .map((f) => Date.parse(hora(f)))
  .filter(Number.isFinite)
  .sort((a, b) => a - b);
const pasos = tiempos.slice(1).map((t, i) => Math.round((t - tiempos[i]) / 60_000));
// Cada volumen (01, 02…) es un barrido distinto: la cadencia útil se mide por separado.
const porVolumen: Record<string, number[]> = {};
for (const f of listaFrames) {
  const v = String(f.vol_nr ?? f.volume ?? f.vol ?? 'sin-dato');
  const t = Date.parse(hora(f));
  if (Number.isFinite(t)) (porVolumen[v] ??= []).push(t);
}
const minutosPorVolumen = Object.fromEntries(
  Object.entries(porVolumen).map(([v, ts]) => {
    ts.sort((a, b) => a - b);
    return [v, ts.slice(1).map((t, i) => Math.round((t - ts[i]) / 60_000))];
  }),
);
const resumen = {
  relevado: new Date().toISOString(),
  radares: lista.length,
  ejemploRadar: lista[0] ?? null,
  camposRadar: lista[0] ? Object.keys(lista[0]) : [],
  radarElegido: codigo,
  cuadros: listaFrames.length,
  camposCuadro: listaFrames[0] ? Object.keys(listaFrames[0]) : [],
  ejemploCuadro: ultimo ?? null,
  minutosEntreCuadros: pasos,
  minutosPorVolumen,
  latenciaUltimoMin: tiempos.length ? Math.round((Date.now() - tiempos[tiempos.length - 1]) / 60_000) : null,
  png,
  rutasEnElVisor: [...rutas].sort(),
  notas,
  pedidos,
};
writeFileSync(join(OUT, 'relevamiento.json'), JSON.stringify(resumen, null, 2));
console.log('\n' + JSON.stringify({ ...resumen, pedidos: undefined }, null, 2));
console.log(`\nGuardado en ${OUT}. Pasale a Claude el resumen o comiteá esa carpeta.`);
