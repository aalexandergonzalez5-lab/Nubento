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
import { inflateSync } from 'node:zlib';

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

/**
 * Decodifica un PNG de 8 bits y cuenta sus píxeles: transparentes, blancos opacos y con color.
 * Sirve para distinguir "tesela vacía" de "tesela con radar" sin mirar la imagen.
 */
function contarPixeles(
  b: Uint8Array,
  paleta?: Set<string>,
): { total: number; transparentes: number; blancos: number; conColor: number; enPaleta?: number } | string {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 33 || dv.getUint32(0) !== 0x89504e47) return 'no es PNG';
  const ancho = dv.getUint32(16);
  const alto = dv.getUint32(20);
  const bits = b[24];
  const tipo = b[25];
  if (bits !== 8 || b[28] !== 0) return `formato no soportado (bits=${bits}, entrelazado=${b[28]})`;
  const canales = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[tipo];
  if (!canales) return `tipo de color ${tipo} no soportado`;
  const idat: Uint8Array[] = [];
  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  for (let i = 8; i + 8 <= b.length; ) {
    const len = dv.getUint32(i);
    const t = texto(b.subarray(i + 4, i + 8));
    const d = b.subarray(i + 8, i + 8 + len);
    if (t === 'IDAT') idat.push(d);
    if (t === 'PLTE') plte = d;
    if (t === 'tRNS') trns = d;
    i += 12 + len;
  }
  const crudo = inflateSync(Buffer.concat(idat));
  const fila = ancho * canales;
  const px = new Uint8Array(fila * alto);
  for (let y = 0; y < alto; y++) {
    const filtro = crudo[y * (fila + 1)];
    for (let x = 0; x < fila; x++) {
      const v = crudo[y * (fila + 1) + 1 + x];
      const a = x >= canales ? px[y * fila + x - canales] : 0;
      const u = y > 0 ? px[(y - 1) * fila + x] : 0;
      const c = x >= canales && y > 0 ? px[(y - 1) * fila + x - canales] : 0;
      let pred = 0;
      if (filtro === 1) pred = a;
      else if (filtro === 2) pred = u;
      else if (filtro === 3) pred = (a + u) >> 1;
      else if (filtro === 4) {
        const p = a + u - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      px[y * fila + x] = (v + pred) & 255;
    }
  }
  let transparentes = 0, blancos = 0, conColor = 0, enPaleta = 0;
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  for (let i = 0; i < ancho * alto; i++) {
    let r: number, g: number, bl: number, al = 255;
    const o = i * canales;
    if (tipo === 3) {
      const k = px[o];
      [r, g, bl] = plte ? [plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2]] : [0, 0, 0];
      if (trns && k < trns.length) al = trns[k];
    } else if (tipo === 0 || tipo === 4) {
      r = g = bl = px[o];
      if (tipo === 4) al = px[o + 1];
    } else {
      [r, g, bl] = [px[o], px[o + 1], px[o + 2]];
      if (tipo === 6) al = px[o + 3];
    }
    if (al === 0) transparentes++;
    else if (r > 245 && g > 245 && bl > 245) blancos++;
    else conColor++;
    if (al > 0 && paleta?.has(`#${hex(r)}${hex(g)}${hex(bl)}`)) enPaleta++;
  }
  // enPaleta ≈ píxeles visibles → los colores son exactos y se pueden "despintar" a dBZ.
  return { total: ancho * alto, transparentes, blancos, conColor, ...(paleta?.size ? { enPaleta } : {}) };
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

// 5. Paletas. La respuesta trae `available_colormaps`: bajamos todas (son 4 a la fecha) para la leyenda y para
// ver si alguna es fácil de invertir (p. ej. una en escala de grises).
const infoGrc = json(await pedir(`${API}/colormap/info/DBZH?colormap=grc_th`, 'colormap-info-DBZH-grc_th.json'));
for (const cm of (infoGrc?.available_colormaps ?? []).filter((c: string) => c !== 'grc_th').slice(0, 8)) {
  await pedir(`${API}/colormap/info/DBZH?colormap=${encodeURIComponent(cm)}`, `colormap-info-DBZH-${cm}.json`);
}
await pedir(`${API}/colormap/info/${PRODUCTO}?colormap=${PALETA}`, 'colormap-info.json');
/** Colores exactos de grc_th (la paleta por defecto del COG): para medir si las teselas usan solo esos colores. */
const coloresGrc = new Set<string>((infoGrc?.colors ?? []).map((c: string) => c.toLowerCase()));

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
  // Tiles XYZ (campo tile_url de /cogs/latest). Pedimos todas las teselas z7 que cubren el radar y contamos
  // sus píxeles con color, para distinguir "no había lluvia ahí" de "la tesela sale vacía siempre".
  // También registramos access-control-allow-origin: si falta, el navegador no puede usarlas directo en MapLibre.
  const b = ultimo.bbox;
  if (ultimo.tile_url && b) {
    notas.push(`Barrido ${ultimo.id}: data_min=${ultimo.data_min} data_max=${ultimo.data_max} dBZ (si el máximo es bajo, es normal que casi no haya color)`);
    const tx = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
    const ty = (lat: number, z: number) =>
      Math.floor(((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 2 ** z);
    const urlTesela = (z: number, x: number, y: number, extra = '') =>
      new URL(String(ultimo.tile_url).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)) + extra, SITE).href;
    const z = 7;
    let mejor: { x: number; y: number; color: number } | null = null;
    for (let x = tx(b.min_lon, z); x <= tx(b.max_lon, z); x++) {
      for (let y = ty(b.max_lat, z); y <= ty(b.min_lat, z); y++) {
        const t = await pedir(urlTesela(z, x, y), `tile-${ultimo.id}-${z}-${x}-${y}.png`);
        if (t?.status !== 200) continue;
        const c = contarPixeles(t.body, coloresGrc);
        notas.push(`Tesela ${z}/${x}/${y}: ${JSON.stringify(c)}`);
        if (typeof c !== 'string' && (!mejor || c.conColor > mejor.color)) mejor = { x, y, color: c.conColor };
      }
    }
    // Variantes sobre la tesela central: con la paleta del COG y con la fila invertida (convención TMS).
    const cx = tx((b.min_lon + b.max_lon) / 2, z);
    const cy = ty((b.min_lat + b.max_lat) / 2, z);
    const paleta = `?colormap=${ultimo.cog_cmap ?? 'grc_th'}&vmin=${ultimo.cog_vmin ?? -20}&vmax=${ultimo.cog_vmax ?? 70}`;
    for (const [nombre, url] of [
      ['con paleta', urlTesela(z, cx, cy, paleta)],
      ['fila invertida (TMS)', urlTesela(z, cx, 2 ** z - 1 - cy)],
    ] as const) {
      const t = await pedir(url);
      if (t?.status === 200) notas.push(`Tesela central, ${nombre}: ${JSON.stringify(contarPixeles(t.body, coloresGrc))}`);
    }
    if (mejor) notas.push(`Tesela z7 con más color: ${z}/${mejor.x}/${mejor.y} (${mejor.color} px). Abrila en el navegador: ${urlTesela(z, mejor.x, mejor.y)}`);
    else notas.push('Ninguna tesela z7 respondió 200.');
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
