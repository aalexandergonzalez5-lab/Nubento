/**
 * Lluvia y temperatura mes a mes desde 1950 en toda la región, para comparar lo de ahora con lo de siempre: PREC/L (Chen y otros, 2002) y GHCN_CAMS (Fan y van den Dool,
 * 2008), del Centro de Predicción Climática de la NOAA. Las dos se arman con estaciones y cubren todo cada 0,5°. La primera vez son unas 900 bajadas chicas y un
 * archivo de 75 MB; después, una vez por mes, solo lo nuevo.
 */
import { NADA, REGION_LLUVIA, empaca } from '../../shared/mapas-clima.ts';
import type { EnsoMapa, Estacion4, HistoriaPunto } from '../../shared/historia-clima.ts';
import { ESTACIONES4 } from '../../shared/historia-clima.ts';
import type { TextFile } from '../github-file.ts';
import { decodeGrib2 } from './gfs/grib2.ts';

const FTP = 'https://ftp.cpc.ncep.noaa.gov';
export const URL_LLUVIA = (y: number) => `${FTP}/precip/50yr/gauge/0.5deg/format_bin_lnx/precl_mon_v1.0.lnx.${y}.gri0.5m`;
export const URL_TEMP = `${FTP}/wd51yf/GHCN_CAMS/ghcn_cams_1948_cur.grb`;
export const DESDE = 1950;
const DAY = 86400_000, G = REGION_LLUVIA, CASILLAS = G.ni * G.nj;
/** El archivo mensual: 720 × 360 números por campo, de sur a norte; por mes, lluvia y cuántas estaciones. */
const CAMPO = 720 * 360 * 4, FILA0 = Math.round((G.norte - G.nj * G.paso + 90) * 2), COL0 = Math.round((360 + G.oeste) * 2);
export type BajarParte = (url: string, r?: [number, number]) => Promise<Uint8Array>;
export const bajarParte: BajarParte = async (url, r) => {
  for (let k = 0; ; k++)
    try {
      const x = await fetch(url, { headers: { 'user-agent': 'Nubento/0.1 (historia del clima; una vez por mes)', ...(r ? { range: `bytes=${r[0]}-${r[1]}` } : {}) }, signal: AbortSignal.timeout(180_000) });
      if (!x.ok || (r && x.status !== 206)) throw Object.assign(new Error(`HTTP ${x.status} en ${new URL(url).hostname}`), { fijo: x.status === 404 || x.status === 416 });
      return new Uint8Array(await x.arrayBuffer());
    } catch (e) {
      if (k >= 2 || (e as { fijo?: boolean }).fijo) throw e;
      await new Promise((ok) => setTimeout(ok, 2000 * (k + 1)));
    }
};
const diasDe = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const parteLluvia = (m: number): [number, number] => { const a = m * 2 * CAMPO + FILA0 * 720 * 4; return [a, a + G.nj * 720 * 4 - 1]; };
/** Un mes: décimas de milímetro por día → mm del mes, de norte a sur. */
export function leerLluvia(b: Uint8Array, y: number, m: number): Int16Array | null {
  if (b.length !== G.nj * 720 * 4) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Int16Array(CASILLAS).fill(NADA), d = diasDe(y, m) / 10;
  let n = 0;
  for (let j = 0; j < G.nj; j++)
    for (let i = 0; i < G.ni; i++) {
      const x = v.getFloat32(((G.nj - 1 - j) * 720 + COL0 + i) * 4, true);
      if (x >= 0 && x < 2000) { out[j * G.ni + i] = Math.round(x * d); n++; }
    }
  return n > 500 ? out : null;
}
/** Los mensajes de un archivo GRIB2: dónde empieza cada uno, y su año y mes. */
export function mensajes(b: Uint8Array): { a: number; z: number; y: number; m: number }[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
  for (let o = 0; o + 40 < b.length; ) {
    if (v.getUint32(o) !== 0x47524942) break;
    const n = Number(v.getBigUint64(o + 8));
    if (!(n > 40)) break;
    out.push({ a: o, z: o + n, y: v.getUint16(o + 28), m: v.getUint8(o + 30) - 1 });
    o += n;
  }
  return out;
}
/** Un mes de temperatura media (°C × 100). */
export function leerTemp(b: Uint8Array): Int16Array {
  const f = decodeGrib2(b), out = new Int16Array(CASILLAS).fill(NADA);
  if (f.ni !== 720 || f.nj !== 360) throw new Error('temperatura: cambió la grilla');
  for (let j = 0; j < G.nj; j++)
    for (let i = 0; i < G.ni; i++) {
      const fila = f.northToSouth ? Math.round((90 - G.norte) * 2) + j : 359 - Math.round((90 - G.norte) * 2) - j;
      let x = f.values[fila * 720 + COL0 + i];
      if (x > 150 && x < 350) x -= 273.15;
      if (x > -60 && x < 60) out[j * G.ni + i] = Math.round(x * 100);
    }
  return out;
}

/** «Año, trimestre centrado en el mes k (0 a 11), índice». */
export type Roni = [number, number, number][];
/** Meses de cada estación y el mes del medio, que es el del trimestre del índice. El verano lleva el año de enero. */
const MESES4: Record<Estacion4, number[]> = { verano: [-1, 0, 1], otono: [2, 3, 4], invierno: [5, 6, 7], primavera: [8, 9, 10] };
/** Qué pasó con la lluvia cada vez que hubo Niño o Niña, contra todos los años: % de diferencia y en cuántos coincidió. */
export function mapaEnso(mm: Int16Array, meses: number, roni: Roni): EnsoMapa['x'] {
  const ind = new Map(roni.map(([y, m, v]) => [`${y}-${m}`, v])), anos = Math.floor(meses / 12) + 1;
  return ESTACIONES4.flatMap((e) =>
    (['nino', 'nina'] as const).map((que) => {
      const ys: { k: number[]; es: boolean }[] = [];
      for (let a = 0; a < anos; a++) {
        const k = MESES4[e].map((m) => a * 12 + m), v = ind.get(`${DESDE + a}-${MESES4[e][1]}`);
        if (k[0] >= 0 && k[2] < meses && v !== undefined) ys.push({ k, es: que === 'nino' ? v >= 0.5 : v <= -0.5 });
      }
      const n = ys.filter((q) => q.es).length, b = new Int16Array(CASILLAS).fill(NADA);
      for (let c = 0; c < CASILLAS; c++) {
        const t = ys.map((q) => { const w = q.k.map((m) => mm[m * CASILLAS + c]); return w.includes(NADA) ? NaN : w[0] + w[1] + w[2]; });
        if (t.some(Number.isNaN)) continue;
        const media = t.reduce((s, x) => s + x, 0) / t.length, suyos = t.filter((_, i) => ys[i].es), dif = (suyos.reduce((s, x) => s + x, 0) / n / media - 1) * 100;
        // Donde no llueve nunca, un porcentaje no dice nada.
        if (media < 30) continue;
        const iguales = suyos.filter((x) => (dif < 0 ? x < media : x > media)).length / n;
        // Si coincidió en menos de 6 de cada 10, no es una señal.
        b[c] = iguales < 0.6 ? 0 : Math.round(dif);
      }
      return { e, que, n, b: empaca(b) };
    }),
  );
}

export class HistoriaClima {
  private bajar: BajarParte;
  private file: TextFile | null;
  private roni: () => Promise<Roni | null>;
  /** Un mes detrás de otro desde enero de 1950. */
  private mm: Int16Array | null = null;
  private te: Int16Array | null = null;
  private mapa: { meses: number; v: EnsoMapa } | null = null;
  private pide: Promise<void> | null = null;
  private hasta = 0;

  constructor(bajar: BajarParte, file: TextFile | null, roni: () => Promise<Roni | null>) {
    this.bajar = bajar;
    this.file = file;
    this.roni = roni;
  }
  private async traerLluvia(now: number, antes: Int16Array | null): Promise<Int16Array | null> {
    const y1 = new Date(now).getUTCFullYear(), total = (y1 - DESDE + 1) * 12, out = new Int16Array(total * CASILLAS).fill(NADA);
    if (antes) out.set(antes.subarray(0, Math.min(antes.length, out.length)));
    // El año en curso y el anterior se vuelven a bajar: la NOAA los corrige.
    const desde = antes ? Math.max(0, antes.length / CASILLAS - 14) : 0, faltan = Array.from({ length: total - desde }, (_, k) => desde + k).filter((k) => Date.UTC(DESDE, k + 1, 1) < now);
    const hay = new Set<number>();
    let i = 0;
    await Promise.all(Array.from({ length: 5 }, async () => {
      while (i < faltan.length) {
        const k = faltan[i++], y = DESDE + Math.floor(k / 12), m = k % 12;
        const x = await this.bajar(URL_LLUVIA(y), parteLluvia(m)).then((b) => leerLluvia(b, y, m)).catch((e) => { if (k < total - 14) throw e; return null; });
        if (x) { out.set(x, k * CASILLAS); hay.add(k); }
      }
    }));
    let n = desde;
    while (hay.has(n) || (antes && n * CASILLAS < antes.length && !hay.has(n))) n++;
    return n > 240 ? out.slice(0, n * CASILLAS) : null;
  }
  private async traerTemp(): Promise<Int16Array | null> {
    const b = await this.bajar(URL_TEMP), ms = mensajes(b).filter((q) => q.y >= DESDE);
    if (ms.length < 240 || ms[0].y !== DESDE || ms[0].m !== 0) return null;
    const out = new Int16Array(ms.length * CASILLAS);
    for (const [k, q] of ms.entries()) {
      if ((q.y - DESDE) * 12 + q.m !== k) return out.slice(0, k * CASILLAS);
      out.set(leerTemp(b.subarray(q.a, q.z)), k * CASILLAS);
      // De a uno y con respiro: el servidor atiende gente mientras tanto.
      await new Promise((ok) => setTimeout(ok, 5));
    }
    return out;
  }
  private async renovar(now: number) {
    if (!this.mm && this.file) {
      const b = await this.file.readBytes().catch(() => null);
      if (b && b.length > 8) {
        const n = b.readUInt32LE(0) * CASILLAS, m = b.readUInt32LE(4) * CASILLAS;
        if (b.length === 8 + (n + m) * 2) { const u = Uint8Array.from(b.subarray(8)); this.mm = n ? new Int16Array(u.buffer, 0, n) : null; this.te = m ? new Int16Array(u.buffer, n * 2, m) : null; }
      }
    }
    // Lo nuevo sale en los primeros días de cada mes. Con lo del mes pasado ya guardado, no hay nada que pedir.
    const pasado = (new Date(now).getUTCFullYear() - DESDE) * 12 + new Date(now).getUTCMonth(), tiene = (x: Int16Array | null) => !!x && x.length >= pasado * CASILLAS;
    this.hasta = now + (tiene(this.mm) && tiene(this.te) ? 12 * 3600_000 : this.mm && this.te ? DAY : 1800_000);
    if (tiene(this.mm) && tiene(this.te)) return;
    const avisa = (e: Error) => { console.warn(`[historia] ${e.message}`); return null; };
    if (!tiene(this.mm)) this.mm = (await this.traerLluvia(now, this.mm).catch(avisa)) ?? this.mm;
    if (!tiene(this.te)) this.te = (await this.traerTemp().catch(avisa)) ?? this.te;
    if (!this.file || (!this.mm && !this.te)) return;
    const mm = this.mm ?? new Int16Array(), te = this.te ?? new Int16Array();
    const h = Buffer.alloc(8), de = (x: Int16Array) => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
    h.writeUInt32LE(mm.length / CASILLAS, 0);
    h.writeUInt32LE(te.length / CASILLAS, 4);
    await this.file.writeBytes(Buffer.concat([h, de(mm), de(te)]), 'Historia del clima').catch(avisa);
  }
  start() {
    const va = () => void this.listo(Date.now(), true);
    setTimeout(va, 240_000).unref();
    setInterval(va, 6 * 3600_000).unref();
  }
  private async listo(now: number, espera = false) {
    if (!this.pide && now >= this.hasta) this.pide = this.renovar(now).catch(() => undefined).finally(() => { this.pide = null; });
    if (this.pide && (espera || !this.mm)) await Promise.race([this.pide, new Promise((ok) => setTimeout(ok, espera ? 30 * 60_000 : 800).unref())]);
  }
  /** null: todavía no está. */
  async punto(lon: number, lat: number, now = Date.now(), espera = false): Promise<HistoriaPunto | null> {
    await this.listo(now, espera);
    if (!this.mm || !this.te) return null;
    // La casilla con dato más cercana, hasta un grado: en la costa la propia puede ser mar.
    let c = -1, d = 1.01;
    for (let k = 0; k < CASILLAS; k++) {
      if (this.mm[k] === NADA || this.te[k] === NADA) continue;
      const q = Math.hypot(G.oeste + ((k % G.ni) + 0.5) * G.paso - lon, G.norte - (Math.floor(k / G.ni) + 0.5) * G.paso - lat);
      if (q < d) [c, d] = [k, q];
    }
    const serie = (x: Int16Array, f: number) => Array.from({ length: x.length / CASILLAS }, (_, m) => (x[m * CASILLAS + c] === NADA ? null : x[m * CASILLAS + c] / f));
    return { desde: DESDE, mm: c < 0 ? [] : serie(this.mm, 1), te: c < 0 ? [] : serie(this.te, 100), roni: (await this.roni().catch(() => null)) ?? [] };
  }
  /** Lluvia normal de un año (1991 a 2020) en cada casilla de esa grilla; null si todavía no está. */
  lluviaAnual(): Float32Array | null {
    if (!this.mm) return null;
    const out = new Float32Array(CASILLAS), a = (1991 - DESDE) * 12;
    for (let k = a; k < a + 360; k++) for (let c = 0; c < CASILLAS; c++) out[c] += Math.max(0, this.mm[k * CASILLAS + c]) / 30;
    return out;
  }
  async enso(now = Date.now()): Promise<EnsoMapa | null> {
    await this.listo(now);
    const r = this.mm && (await this.roni().catch(() => null));
    if (!this.mm || !r) return null;
    const meses = this.mm.length / CASILLAS;
    if (this.mapa?.meses !== meses) this.mapa = { meses, v: { desde: DESDE, x: mapaEnso(this.mm, meses, r) } };
    return this.mapa.v;
  }
}
