/**
 * Los mapas de Climatología. De la NASA (GIBS, uso libre citándola): humedad del suelo (SMAP), verdor (VIIRS), temperatura del mar y hielo (MUR25) y focos de
 * calor (VIIRS). De la NOAA (CPC): lluvia medida contra lo normal. GIBS sirve dibujos: cada color se pasa a su valor con la tabla oficial de cada capa.
 * El suelo y las plantas se comparan con la misma fecha de los años anteriores; con eso y la lluvia sale «agua en el campo», un índice de Nubento.
 */
import { gunzipSync } from 'node:zlib';
import type { TextFile } from '../github-file.ts';
import { decodePngRgba } from '../png.ts';
import { DIAS_LLUVIA, NADA, PACIFICO, POLO, REGION, REGION_LLUVIA, abre, empaca, type Dato, type DiasLluvia, type Foco, type Grilla, type MapasClima } from '../../shared/mapas-clima.ts';

const GIBS = 'https://gibs.earthdata.nasa.gov', LLUVIA = 'https://ftp.cpc.ncep.noaa.gov/GIS/GRADS_GIS/GeoTIFF/Global_Precip_Monitoring';
const HOUR = 3600_000, DAY = 24 * HOUR;
/** Años con los que se compara el suelo y el hielo; el verdor (VIIRS de NOAA-20) hay desde 2018. */
const ANOS = 10, MINIMO = 5;
export const CAPA = {
  suelo: { id: 'SMAP_L4_Analyzed_Root_Zone_Soil_Moisture', tms: '2km', colores: 'SMAP_Analyzed_Soil_Moisture', desde: 2016, vieja: 20 },
  plantas: { id: 'VIIRS_NOAA20_L3_NDVI_16Day', tms: '500m', colores: 'MODIS_L3_NDVI', desde: 2018, vieja: 50 },
  mar: { id: 'GHRSST_L4_MUR25_Sea_Surface_Temperature_Anomalies', tms: '2km', colores: 'GHRSST_Sea_Surface_Temperature_Anomalies', desde: 2003, vieja: 10 },
  hielo: { id: 'GHRSST_L4_MUR25_Sea_Ice_Concentration', tms: '2km', colores: 'GHRSST_Sea_Ice_Concentration', desde: 2003, vieja: 10 },
} as const;
type Capa = keyof typeof CAPA;
export type BajarBytes = (url: string) => Promise<Uint8Array>;
export const bajarMapa: BajarBytes = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': 'Nubento/1.0' }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`mapa ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Color → valor. En las puntas abiertas («3 o más») queda un paso más allá, para poder decirlo así. */
export function leerColores(xml: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const [m] of xml.matchAll(/<ColorMapEntry [^>]*>/g)) {
    const c = /rgb="(\d+),(\d+),(\d+)"/.exec(m), v = / value="[[(]([^\])]*)[\])]"/.exec(m)?.[1].split(',');
    if (!c || !v || /nodata="true"/.test(m)) continue;
    const a = Number(v[0]), b = Number(v[1] ?? v[0]), n = v[0] === '-INF' ? b - 0.1 : v[1] === '+INF' ? a + 0.1 : (a + b) / 2;
    if (Number.isFinite(n)) out.set((Number(c[1]) << 16) | (Number(c[2]) << 8) | Number(c[3]), n);
  }
  return out;
}
/** De dibujo a valores, juntando `junta`×`junta` píxeles por casilla. null si los colores no son los de la tabla: no se inventa. */
export function leerDibujo(png: Uint8Array, colores: Map<number, number>, junta = 1): { ni: number; nj: number; v: Float32Array } | null {
  const p = decodePngRgba(png);
  if (!p) return null;
  const ni = p.width / junta, nj = p.height / junta, v = new Float32Array(ni * nj).fill(NaN);
  let pintados = 0, raros = 0;
  for (let j = 0; j < nj; j++)
    for (let i = 0; i < ni; i++) {
      let s = 0, n = 0;
      for (let b = 0; b < junta; b++)
        for (let a = 0; a < junta; a++) {
          const k = ((j * junta + b) * p.width + i * junta + a) * 4;
          if (p.rgba[k + 3] < 200) continue;
          pintados++;
          const x = colores.get((p.rgba[k] << 16) | (p.rgba[k + 1] << 8) | p.rgba[k + 2]);
          if (x === undefined) raros++;
          else { s += x; n++; }
        }
      if (n) v[j * ni + i] = s / n;
    }
  return pintados < p.width * p.height * 0.02 || raros > pintados * 0.05 ? null : { ni, nj, v };
}
/** La última fecha que hay, de «2026-11-19/2026-12-22/P1D». */
export const ultimaFecha = (xml: string): string | null => [...(/<Domain>([^<]*)/.exec(xml)?.[1] ?? '').matchAll(/\d{4}-\d\d-\d\d/g)].map((m) => m[0]).sort().at(-1) ?? null;
/** El mismo día del año (contando desde el 1 de enero, como los juegos de 16 días) en otro año. */
export function mismoDia(dia: string, ano: number): string {
  const y = Number(dia.slice(0, 4)), n = Math.round((Date.parse(dia) - Date.UTC(y, 0, 1)) / DAY);
  return iso(Date.UTC(ano, 0, 1) + n * DAY);
}
/** Promedio y desvío de cada casilla; hacen falta al menos cinco años. */
export function normal(xs: Float32Array[]): { media: Float32Array; desvio: Float32Array } {
  const n = xs[0].length, media = new Float32Array(n).fill(NaN), desvio = new Float32Array(n).fill(NaN);
  for (let k = 0; k < n; k++) {
    let s = 0, q = 0, c = 0;
    for (const x of xs) if (!Number.isNaN(x[k])) { s += x[k]; q += x[k] * x[k]; c++; }
    if (c < MINIMO) continue;
    media[k] = s / c;
    desvio[k] = Math.sqrt(Math.max(0, q / c - media[k] ** 2));
  }
  return { media, desvio };
}
const enteros = (n: number, f: (k: number) => number) => Int16Array.from({ length: n }, (_, k) => { const v = f(k); return Number.isFinite(v) ? Math.max(-32000, Math.min(32000, Math.round(v))) : NADA; });

/** Los GeoTIFF de la NOAA: 722 × 360 números de 32 bits, sin comprimir, medio grado; la primera columna está centrada en −0,25°. */
export function leerTiff(b: Uint8Array): ((lon: number, lat: number) => number) | null {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 1e5 || d.getUint32(0, true) !== 0x002a4949) return null;
  const p = d.getUint32(4, true), tag = new Map<number, [number, number]>();
  for (let k = 0; k < d.getUint16(p, true); k++) { const q = p + 2 + k * 12, t = d.getUint16(q + 2, true); tag.set(d.getUint16(q, true), [d.getUint32(q + 4, true), t === 3 ? d.getUint16(q + 8, true) : d.getUint32(q + 8, true)]); }
  const w = tag.get(256)?.[1], h = tag.get(257)?.[1], tiras = tag.get(273), esc = tag.get(33550)?.[1], ori = tag.get(33922)?.[1];
  if (!w || !h || !tiras || !esc || !ori || tag.get(258)?.[1] !== 32 || tag.get(259)?.[1] !== 1 || tag.get(278)?.[1] !== 1 || tiras[0] !== h) return null;
  const sx = d.getFloat64(esc, true), sy = d.getFloat64(esc + 8, true), x0 = d.getFloat64(ori + 24, true), y0 = d.getFloat64(ori + 32, true);
  return (lon, lat) => {
    const i = Math.floor((((lon - x0) % 360) + 360) % 360 / sx), j = Math.floor((y0 - lat) / sy);
    if (i >= w || j < 0 || j >= h) return NaN;
    const v = d.getFloat32(d.getUint32(tiras[1] + j * 4, true) + i * 4, true);
    return v < -900 || v > 1e6 ? NaN : v;
  };
}

/** Lo justo de una tesela vectorial (MVT): los puntos, de 0 a 1 dentro de la tesela, y su potencia. */
export function leerFocos(bytes: Uint8Array): { x: number; y: number; frp: number }[] {
  const b = bytes[0] === 0x1f && bytes[1] === 0x8b ? new Uint8Array(gunzipSync(bytes)) : bytes, d = new DataView(b.buffer, b.byteOffset, b.byteLength), out: { x: number; y: number; frp: number }[] = [];
  let p = 0;
  const vi = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; };
  const campos = (fin: number, f: (n: number, tipo: number) => boolean) => { while (p < fin) { const t = vi(), n = t >> 3, w = t & 7; if (!f(n, w)) { if (w === 0) vi(); else if (w === 1) p += 8; else if (w === 5) p += 4; else if (w === 2) { const l = vi(); p += l; } else throw new Error('mvt'); } } };
  const td = new TextDecoder();
  campos(b.length, (n) => {
    if (n !== 3) return false;
    const fin = vi() + p, claves: string[] = [], vals: number[] = [], fs: { tags: number[]; x: number; y: number }[] = [];
    let ext = 4096;
    campos(fin, (c) => {
      if (c === 5) { ext = vi(); return true; }
      if (c === 3) { const l = vi(); claves.push(td.decode(b.subarray(p, p + l))); p += l; return true; }
      if (c === 4) {
        const f = vi() + p;
        let v = NaN;
        campos(f, (q) => { if (q === 1) { const l = vi(); v = Number(td.decode(b.subarray(p, p + l))); p += l; } else if (q === 2) { v = d.getFloat32(p, true); p += 4; } else if (q === 3) { v = d.getFloat64(p, true); p += 8; } else v = vi(); return true; });
        vals.push(v);
        return true;
      }
      if (c === 2) {
        const f = vi() + p, tags: number[] = [];
        let x = NaN, y = NaN;
        campos(f, (q) => {
          if (q !== 2 && q !== 4) return false;
          const g = vi() + p, xs: number[] = [];
          while (p < g) xs.push(vi());
          if (q === 2) tags.push(...xs);
          else { const z = (k: number) => (k % 2 ? -(k + 1) / 2 : k / 2); x = z(xs[1]); y = z(xs[2]); }
          return true;
        });
        fs.push({ tags, x, y });
        return true;
      }
      return false;
    });
    for (const f of fs) {
      const k = f.tags.findIndex((t, q) => q % 2 === 0 && claves[t] === 'FRP');
      if (f.x >= 0 && f.y >= 0 && f.x < ext && f.y < ext) out.push({ x: f.x / ext, y: f.y / ext, frp: k < 0 ? 0 : vals[f.tags[k + 1]] || 0 });
    }
    return true;
  });
  return out;
}
/** De a unos 10 km: cuántos focos y la potencia del más fuerte. */
export function juntarFocos(xs: { lon: number; lat: number; frp: number }[]): Foco[] {
  const m = new Map<string, Foco>();
  for (const { lon, lat, frp } of xs) {
    if (lon < -80 || lon > -34 || lat < -58 || lat > -14) continue;
    const a = Math.round(lon * 10) / 10, b = Math.round(lat * 10) / 10, k = `${a} ${b}`, q = m.get(k);
    if (q) { q[2]++; q[3] = Math.max(q[3], Math.round(frp)); }
    else m.set(k, [a, b, 1, Math.round(frp)]);
  }
  return [...m.values()].sort((a, b) => a[2] - b[2]);
}

/**
 * Agua en el campo, de −2 (muy seco) a 2 (muy húmedo). Suelo: cuántos desvíos se aparta de lo normal para la fecha, con un piso de 0,02 m³/m³ para que un lugar
 * que casi no cambia no parezca extremo. Lluvia de 90 días contra lo normal, solo donde en esos días suele llover algo (40 mm o más). Pesan 60 y 40.
 */
export function aguaCampo(suelo: number, media: number, desvio: number, mm: number, pct: number): number {
  const c = (v: number) => Math.max(-2, Math.min(2, v)), s = c((suelo - media) / Math.max(0.02, desvio)), normalMm = pct > 0 ? mm / (pct / 100) : 0, l = pct > 0 && normalMm >= 40 ? c((pct - 100) / 40) : NaN;
  return Number.isNaN(s) ? NaN : Number.isNaN(l) ? s : 0.6 * s + 0.4 * l;
}

interface Guardado extends MapasClima { crudo?: { dia: string; s: string; m: string; d: string } }
const VACIO: Guardado = { campo: null, suelo: null, plantas: null, lluvia: null, mar: null, hielo: null, fuegos: null };

export class MapasDelClima {
  private bajar: BajarBytes;
  private file: TextFile | null;
  private v: Guardado | null = null;
  private pide: Promise<void> | null = null;
  private colores = new Map<string, Promise<Map<number, number>>>();
  private hasta = 0;

  constructor(bajar: BajarBytes, file: TextFile | null) {
    this.bajar = bajar;
    this.file = file;
  }
  private texto = async (u: string) => new TextDecoder().decode(await this.bajar(u));
  private paleta(c: Capa) {
    const k = CAPA[c].colores;
    let p = this.colores.get(k);
    if (!p) {
      p = this.texto(`${GIBS}/colormaps/v1.3/${k}.xml`).then(leerColores);
      p.catch(() => this.colores.delete(k));
      this.colores.set(k, p);
    }
    return p;
  }
  private ultima = async (id: string, tms: string, now: number) => ultimaFecha(await this.texto(`${GIBS}/wmts/epsg4326/best/1.0.0/${id}/default/${tms}/all/${iso(now - 60 * DAY)}--${iso(now)}.xml`));
  private async dibujo(c: Capa, dia: string, g: Grilla, junta = 1) {
    const q = new URLSearchParams({ SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetMap', SRS: 'EPSG:4326', FORMAT: 'image/png', TRANSPARENT: 'TRUE', STYLES: '', LAYERS: CAPA[c].id, BBOX: [g.oeste, g.norte - g.nj * g.paso, g.oeste + g.ni * g.paso, g.norte].join(','), WIDTH: String(g.ni * junta), HEIGHT: String(g.nj * junta), TIME: dia });
    const [png, col] = await Promise.all([this.bajar(`${GIBS}/wms/epsg4326/best/wms.cgi?${q}`), this.paleta(c)]);
    return leerDibujo(png, col, junta)?.v ?? null;
  }
  /** La misma fecha de los años anteriores, de a dos por vez para no cargar a nadie. */
  private async antes(c: Capa, dia: string, g: Grilla, junta = 1): Promise<[number, Float32Array][]> {
    const y = Number(dia.slice(0, 4)), anos = Array.from({ length: ANOS }, (_, k) => y - ANOS + k).filter((a) => a >= CAPA[c].desde), out: [number, Float32Array][] = [];
    for (let k = 0; k < anos.length; k += 2)
      for (const [a, v] of await Promise.all(anos.slice(k, k + 2).map(async (a) => [a, await this.dibujo(c, mismoDia(dia, a), g, junta).catch(() => null)] as const))) if (v) out.push([a, v]);
    return out;
  }
  private async traer(now: number, v: Guardado) {
    const y = Object.keys(CAPA) as Capa[], fechas = await Promise.all(y.map((c) => this.ultima(CAPA[c].id, CAPA[c].tms, now).catch(() => null)));
    const dia = Object.fromEntries(y.map((c, k) => [c, fechas[k]])) as Record<Capa, string | null>, nuevo = (c: Capa) => (dia[c] && dia[c] !== v[c]?.dia ? dia[c] : null);
    const f32 = (x: Float32Array) => Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('base64');
    const tareas: (() => Promise<void>)[] = [
      async () => {
        const d = nuevo('mar');
        const g: Grilla = { oeste: -180, norte: 90, paso: 0.25, ni: 1440, nj: 720 }, x = d && (await this.dibujo('mar', d, g));
        if (!d || !x) return;
        // El mundo entero, una vez: de ahí salen la región y el Pacífico.
        const en = (lon: number, lat: number) => x[Math.floor((90 - lat) * 4) * 1440 + (Math.floor((lon + 180) * 4) % 1440)];
        const corta = (q: Grilla) => empaca(enteros(q.ni * q.nj, (k) => en(q.oeste + ((k % q.ni) + 0.5) * q.paso, q.norte - (Math.floor(k / q.ni) + 0.5) * q.paso) * 10));
        v.mar = { dia: d, b: corta(REGION), pacifico: corta(PACIFICO) };
      },
      async () => { v.lluvia = (await this.traerLluvia(now, v.lluvia?.dia)) ?? v.lluvia; },
      async () => { v.fuegos = (await this.traerFuegos(now)) ?? v.fuegos; },
      async () => {
        const d = nuevo('suelo'), x = d && (await this.dibujo('suelo', d, REGION));
        if (!d || !x) return;
        const a = await this.antes('suelo', d, REGION);
        if (a.length < MINIMO) return;
        const { media, desvio } = normal(a.map((q) => q[1]));
        v.suelo = { dia: d, anos: a.length, b: empaca(enteros(x.length, (k) => (x[k] / media[k] - 1) * 100)) };
        v.crudo = { dia: d, s: f32(x), m: f32(media), d: f32(desvio) };
      },
      async () => {
        const d = nuevo('plantas'), x = d && (await this.dibujo('plantas', d, REGION, 2));
        if (!d || !x) return;
        const a = await this.antes('plantas', d, REGION, 2);
        if (a.length < MINIMO) return;
        const { media } = normal(a.map((q) => q[1]));
        v.plantas = { dia: d, anos: a.length, b: empaca(enteros(x.length, (k) => (x[k] - media[k]) * 1000)) };
      },
      async () => {
        const d = nuevo('hielo'), x = d && (await this.dibujo('hielo', d, POLO));
        if (!d || !x) return;
        // Superficie con 15 % de hielo o más, que es como se mide. Se compara con el promedio de la misma fuente, no se da en km².
        const cubre = (q: Float32Array) => q.reduce((s, c, k) => (c >= 15 ? s + Math.cos(((POLO.norte - (Math.floor(k / POLO.ni) + 0.5) * POLO.paso) * Math.PI) / 180) : s), 0);
        const a = (await this.antes('hielo', d, POLO)).map(([n, q]) => [n, cubre(q)] as const);
        if (a.length < MINIMO) return;
        const m = a.reduce((s, q) => s + q[1], 0) / a.length;
        v.hielo = { dia: d, b: empaca(enteros(x.length, (k) => x[k])), anos: [...a, [Number(d.slice(0, 4)), cubre(x)] as const].map(([n, q]) => [String(n), Math.round((q / m - 1) * 1000) / 10]) };
      },
    ];
    // De a una: es un trabajo de fondo y no tiene apuro.
    for (const t of tareas) await t().catch((e) => console.warn(`[mapas-clima] ${(e as Error).message}`));
    for (const c of y) if (v[c] && now - Date.parse(v[c].dia) > CAPA[c].vieja * DAY) v[c] = null;
    if (v.lluvia && now - Date.parse(v.lluvia.dia) > 10 * DAY) v.lluvia = null;
    if (v.fuegos && now - Date.parse(v.fuegos.hasta) > 3 * DAY) v.fuegos = null;
    v.campo = this.campo(v);
  }
  private campo(v: Guardado): Dato | null {
    if (!v.suelo || !v.crudo || !v.lluvia) return null;
    const f = (b: string) => { const u = Uint8Array.from(Buffer.from(b, 'base64')); return new Float32Array(u.buffer); }, s = f(v.crudo.s), m = f(v.crudo.m), d = f(v.crudo.d), mm = abre(v.lluvia.mm[90]), pct = abre(v.lluvia.pct[90]);
    return { dia: v.suelo.dia, b: empaca(enteros(s.length, (k) => { const q = Math.floor(k / REGION.ni / 2) * REGION_LLUVIA.ni + Math.floor((k % REGION.ni) / 2); return aguaCampo(s[k], m[k], d[k], mm[q], pct[q] === NADA ? NaN : pct[q]) * 100; })) };
  }
  private async traerLluvia(now: number, tengo?: string): Promise<MapasClima['lluvia']> {
    for (let k = 1; k <= 5; k++) {
      const dia = iso(now - k * DAY), base = `${LLUVIA}/${dia.replaceAll('-', '')}`;
      if (dia === tengo) return null;
      const lee = async (q: 'accum' | 'pnp', n: DiasLluvia) => {
        const g = leerTiff(await this.bajar(`${base}/${q}_${String(n).padStart(3, '0')}day.tif`));
        if (!g) throw new Error('lluvia: el archivo cambió');
        return [n, empaca(enteros(REGION_LLUVIA.ni * REGION_LLUVIA.nj, (i) => g(REGION_LLUVIA.oeste + ((i % REGION_LLUVIA.ni) + 0.5) * 0.5, REGION_LLUVIA.norte - (Math.floor(i / REGION_LLUVIA.ni) + 0.5) * 0.5)))] as const;
      };
      try {
        const mm = await Promise.all(DIAS_LLUVIA.map((n) => lee('accum', n))), pct = await Promise.all(DIAS_LLUVIA.map((n) => lee('pnp', n)));
        return { dia, mm: Object.fromEntries(mm) as Record<DiasLluvia, string>, pct: Object.fromEntries(pct) as Record<DiasLluvia, string> };
      } catch { /* Todavía no está ese día: el anterior. */ }
    }
    return null;
  }
  /** Los dos últimos días de dos satélites, en teselas de 36°. */
  private async traerFuegos(now: number): Promise<MapasClima['fuegos']> {
    const dias = [iso(now - DAY), iso(now)], xs: { lon: number; lat: number; frp: number }[] = [];
    let bien = 0;
    for (const dia of dias)
      for (const s of ['NOAA20', 'NOAA21'])
        for (const [f, c] of [[2, 2], [2, 3], [2, 4], [3, 2], [3, 3]]) {
          const b = await this.bajar(`${GIBS}/wmts/epsg4326/best/VIIRS_${s}_Thermal_Anomalies_375m_All/default/${dia}/500m/3/${f}/${c}.mvt`).catch(() => null);
          if (!b) continue;
          bien++;
          for (const p of leerFocos(b)) xs.push({ lon: -180 + (c + p.x) * 36, lat: 90 - (f + p.y) * 36, frp: p.frp });
        }
    return bien < 10 ? null : { desde: dias[0], hasta: dias[1], x: juntarFocos(xs) };
  }
  private async renovar(now: number) {
    this.v ??= await Promise.resolve(this.file?.read()).then((t) => (t ? { ...VACIO, ...(JSON.parse(t) as Guardado) } : { ...VACIO }), () => ({ ...VACIO }));
    if (now < this.hasta) return;
    this.hasta = now + 3 * HOUR;
    const v = { ...this.v };
    await this.traer(now, v);
    this.v = v;
    // Si algo no se pudo, se prueba antes.
    if (!v.campo || !v.mar || !v.plantas || !v.hielo || !v.fuegos) this.hasta = now + 15 * 60_000;
    await Promise.resolve(this.file?.write(JSON.stringify(v), 'Mapas del clima')).catch(() => undefined);
  }
  /** Se arma solo, de fondo: nadie espera por la primera vez, que son unas 60 bajadas. */
  start() {
    const va = () => void this.response(Date.now(), true);
    setTimeout(va, 120_000).unref();
    setInterval(va, 3 * HOUR + 60_000).unref();
  }
  /** Lo que haya al momento. null: todavía se está armando por primera vez. */
  async response(now = Date.now(), espera = false): Promise<MapasClima | null> {
    if (!this.pide && (!this.v || now >= this.hasta)) this.pide = this.renovar(now).catch(() => undefined).finally(() => { this.pide = null; });
    if (this.pide && (espera || !this.v)) await Promise.race([this.pide, new Promise((ok) => setTimeout(ok, espera ? 10 * 60_000 : 800).unref())]);
    if (!this.v || (this.pide && !this.v.suelo && !this.v.mar)) return null;
    const { crudo: _, ...v } = this.v;
    return v;
  }
}
