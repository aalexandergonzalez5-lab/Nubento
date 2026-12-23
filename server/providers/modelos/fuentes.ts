/**
 * De dónde sale cada modelo (todos datos abiertos, oficiales y gratis) y cómo se pasa a los campos de tormenta.
 *
 * - ECMWF IFS 0,25° (CC BY 4.0): copia oficial de ECMWF en Google Cloud, bucket «ecmwf-open-data». Con el índice
 *   de cada paso se baja solo lo que hace falta (pedidos por rango).
 * - GFS 0,5° de NOAA: bucket público de AWS «noaa-gfs-bdp-pds» (programa NOAA Open Data Dissemination).
 * - ICON global (~13 km, grilla de triángulos) del Servicio Meteorológico Alemán (DWD), opendata.dwd.de
 *   (licencia CC BY 4.0). Viene archivo por campo y por paso, de todo el mundo.
 */
import { decodeGrib2 } from '../gfs/grib2.ts';
import { G, lclM, mixingRatio, mixingRatioTd, profileAt, profileMean, ship, shear01, shear06, perfilSur, tornadoSur, windex, zeroLevel } from './calc.ts';
import { N, NI, NJ, nearestIndex, regionLimit, sampleIndex, sampleRegular } from './region.ts';
import { humedadDe } from '../../../shared/estaciones.ts';
import type { ModelId } from '../../../shared/modelos.ts';

const UA = 'Nubento/0.1 (pronóstico de tormentas; caché propia, pocos pedidos)';
const TIMEOUT_MS = 60_000;

export interface Net {
  text(url: string): Promise<string | null>;
  bytes(url: string, range?: [number, number]): Promise<Uint8Array>;
}

/**
 * Una corrida son más de mil pedidos: si uno falla se repite ese (hasta 4 veces, esperando cada vez más), no la corrida
 * entera. Un «no existe» no se repite.
 */
export async function insistir<T>(f: () => Promise<T>, esperas = [500, 2000, 6000]): Promise<T> {
  for (let i = 0; ; i++)
    try {
      return await f();
    } catch (e) {
      if (i >= esperas.length || (e as { fijo?: boolean }).fijo) throw e;
      await new Promise((r) => setTimeout(r, esperas[i]));
    }
}
const mal = (url: string, r: Response) => Object.assign(new Error(`${new URL(url).host} respondió ${r.status}`), { fijo: r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 });

export function httpNet(): Net {
  return {
    text: (url) =>
      insistir(async () => {
        const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (r.status === 404 || r.status === 403) return null;
        if (!r.ok) throw mal(url, r);
        return r.text();
      }),
    bytes: (url, range) =>
      insistir(async () => {
        const headers: Record<string, string> = { 'user-agent': UA };
        if (range) headers.range = `bytes=${range[0]}-${range[1]}`;
        const r = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!r.ok) throw mal(url, r);
        return new Uint8Array(await r.arrayBuffer());
      }),
  };
}

/** Campos de tormenta de un paso, en la grilla común. */
/**
 * Viento de cada paso: medio 0–6 km (mu, mv) y cortante de Bunkers (cu, cv), en m/s; velocidad en 500 hPa (v5, m/s); helicidad
 * 0–3 km para el hemisferio sur (h3, m²/s²) y WINDEX de esa hora (wi, nudos), dé o no tormenta el modelo.
 */
export const CLAVES_VIENTO = ['mu', 'mv', 'cu', 'cv', 'v5', 'h3', 'wi'] as const;
export type ClaveViento = (typeof CLAVES_VIENTO)[number];
export interface StepFields {
  cape: Float32Array;
  ship: Float32Array | null;
  shear: Float32Array;
  gust: Float32Array;
  /** Lluvia acumulada desde el comienzo de la corrida (mm). */
  precip: Float32Array;
  /** Isoterma de 0 °C sobre el suelo (m). */
  fzl: Float32Array;
  /** Gradiente de temperatura 700–500 hPa (°C/km); null si el modelo no lo da (ICON: no se baja). */
  lr75: Float32Array | null;
  /** Cortante 0–1 km (m/s); null en ICON (no se bajan los niveles bajos). */
  shear01: Float32Array | null;
  /** Agua precipitable (mm). */
  pwat: Float32Array | null;
  /** Temperatura a 2 m en el instante del paso (°C). */
  t2: Float32Array;
  /** WINDEX de McCann (nudos): ráfaga máxima que podría dar una tormenta; null en ICON (no se bajan los niveles). */
  windex: Float32Array | null;
  /** Índice de tornado (`tornadoSur`), el más alto a unos 75 km; null o ausente en ICON y en los pasos lejanos. */
  tor?: Float32Array | null;
  /** El viento que mueve y organiza las tormentas en ese instante (`ClaveViento`); ausente en ICON y en los pasos lejanos. */
  viento?: Record<ClaveViento, Float32Array>;
  /** Lo que mediría una estación en ese instante: % de humedad, presión al nivel del mar (hPa), viento a 10 m (m/s) y % de cielo cubierto. Solo ECMWF. */
  sup?: { hu: Float32Array; pr: Float32Array; u: Float32Array; v: Float32Array; nu: Float32Array };
}

export interface ModelSource {
  id: ModelId;
  name: string;
  capeKind: 'MU' | 'ML';
  /** Pasos (h) que se bajan. */
  steps: number[];
  /** Da también lo de superficie de cada paso (`sup`): completa lo que las estaciones no miden. */
  sup?: boolean;
  /** Cada cuánto como mucho se busca una corrida nueva (h). */
  everyH: number;
  /** La corrida más nueva que ya tiene todos los pasos (null: ninguna). */
  latestRun(now: number): Promise<Date | null>;
  step(run: Date, h: number): Promise<StepFields>;
  /** Pasos lejanos: solo lo básico (lluvia, temperatura, ráfaga y CAPE), para llegar a 7 días sin bajar los niveles. */
  lejos?: { steps: number[]; step(run: Date, h: number): Promise<StepFields> };
}

/** 3 h hasta 66 h (mañana entero, por parte del día) y 6 h hasta 84 h: tres días enteros (hora argentina). */
export const STEPS_3H = [...Array.from({ length: 23 }, (_, i) => i * 3), 72, 78, 84];
/** De ahí a 7 días, cada 6 h y solo lo básico. */
export const STEPS_LEJOS = Array.from({ length: 14 }, (_, i) => 90 + i * 6);
/** Un paso lejano: lo que no se baja queda «sin dato», nunca en cero. */
const basico = (cape: Float32Array, gust: Float32Array, precip: Float32Array, t2: Float32Array): StepFields => {
  const no = () => new Float32Array(N).fill(NaN);
  return { cape, gust, precip, t2, shear: no(), fzl: no(), ship: null, lr75: null, shear01: null, pwat: null, windex: null };
};
export const STEPS_6H = Array.from({ length: 15 }, (_, i) => i * 6);

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
/** Corridas candidatas, de la más nueva a la más vieja. */
function candidates(now: number, every: number, back = 4): Date[] {
  const t = new Date(now);
  t.setUTCMinutes(0, 0, 0);
  t.setUTCHours(Math.floor(t.getUTCHours() / every) * every);
  return Array.from({ length: back }, (_, i) => new Date(t.getTime() - i * every * 3600_000));
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/** Niveles de presión que se bajan (hPa), de abajo hacia arriba. */
const LV = [1000, 925, 850, 700, 600, 500, 400, 300];
/** Viento en todos los niveles: los altos para la cortante 0–6 km y los bajos para la de 0–1 km. */
const WIND_LV = LV;
const Q_LV = [1000, 925, 850];
/** Humedad hasta 500 hPa para el WINDEX (la isoterma de fusión suele andar entre 700 y 500 hPa). */
const QW_LV = [1000, 925, 850, 700, 600, 500];
/** GFS: temperatura de abajo (para saber de dónde se alimenta la tormenta) y del medio. */
const GFS_T_LV = [1000, 925, 850, 700, 500];
/** ICON: cada nivel es un archivo de todo el mundo (~2,4 MB), así que solo los que rodean los 6 km sobre el llano. */
const ICON_WIND_LV = [500, 400];

/** Las casillas a 75 km o menos (medidas a 33° S). */
const CERCA = Array.from({ length: 81 }, (_, n) => [Math.floor(n / 9) - 4, (n % 9) - 4]).filter(([j, i]) => Math.hypot(j * 27.8, i * 23.3) <= 76);
/** El valor más alto alrededor: los tornados se dan al costado del mejor ambiente y los modelos corren las tormentas. */
export function alrededor(a: Float32Array): Float32Array {
  const o = new Float32Array(N);
  for (let j = 0; j < NJ; j++)
    for (let i = 0; i < NI; i++) {
      let m = NaN;
      for (const [dj, di] of CERCA) {
        const y = j + dj, x = i + di;
        if (y < 0 || x < 0 || y >= NJ || x >= NI) continue;
        const v = a[y * NI + x];
        if (!(m >= v) && !Number.isNaN(v)) m = v;
      }
      o[j * NI + i] = m;
    }
  return o;
}

/** Las cuentas comunes de GFS y ECMWF a partir de los niveles. */
function derive(
  k: { cape: Float32Array; gust: Float32Array; precip: Float32Array; ground: Float32Array; u10: Float32Array; v10: Float32Array; pwat: Float32Array | null; t2: Float32Array; w2: Float32Array },
  z: Map<number, Float32Array>,
  t: Map<number, Float32Array>,
  q: Map<number, Float32Array>,
  u: Map<number, Float32Array>,
  v: Map<number, Float32Array>,
  fzlMsl: Float32Array | null,
): StepFields {
  const toA = new Float32Array(N), wiA = new Float32Array(N), shearA = new Float32Array(N), shipA = new Float32Array(N), fzl = new Float32Array(N), lrA = new Float32Array(N), sh1A = new Float32Array(N);
  const viento = Object.fromEntries(CLAVES_VIENTO.map((c) => [c, new Float32Array(N).fill(NaN)])) as Record<ClaveViento, Float32Array>;
  const tLv = LV.filter((p) => t.has(p));
  for (let i = 0; i < N; i++) {
    const zs = k.ground[i];
    const zw = WIND_LV.map((p) => z.get(p)![i]);
    const uw = WIND_LV.map((p) => u.get(p)![i]), vw = WIND_LV.map((p) => v.get(p)![i]);
    const sh = shear06(k.u10[i], k.v10[i], zs, zw, uw, vw);
    shearA[i] = sh ?? NaN;
    sh1A[i] = shear01(k.u10[i], k.v10[i], zs, zw, uw, vw) ?? NaN;
    // Isoterma de 0 °C: la del modelo si la publica; si no, de los niveles que quedan sobre el suelo.
    let fz: number | null;
    if (fzlMsl) fz = fzlMsl[i] - zs;
    else {
      const above = tLv.filter((p) => z.get(p)![i] > zs);
      const zz = above.map((p) => z.get(p)![i]);
      const tt = above.map((p) => t.get(p)![i] - 273.15);
      const z0 = above.length ? zeroLevel(zz, tt) : null;
      fz = z0 === null ? NaN : Math.max(0, z0 - zs);
    }
    fzl[i] = fz;
    // Parcela más inestable aproximada: el nivel más húmedo de 1000–850 hPa sobre el suelo.
    let w = NaN;
    for (const p of Q_LV) if (z.get(p)![i] > zs) w = Number.isNaN(w) ? mixingRatio(q.get(p)![i]) : Math.max(w, mixingRatio(q.get(p)![i]));
    const lr = (t.get(700)![i] - t.get(500)![i]) / ((z.get(500)![i] - z.get(700)![i]) / 1000);
    lrA[i] = lr;
    const s = Number.isNaN(w) || sh === null ? null : ship(k.cape[i], w, lr, t.get(500)![i] - 273.15, sh, fz);
    shipA[i] = s ?? NaN;
    // WINDEX: perfil de humedad desde 2 m con los niveles que quedan arriba del suelo.
    let wi = NaN;
    if (Number.isFinite(fz) && fz > 0) {
      const pz = [zs + 2], pw = [k.w2[i]];
      for (const p of QW_LV) {
        const zz = z.get(p)![i];
        if (zz > pz[pz.length - 1]) {
          pz.push(zz);
          pw.push(mixingRatio(q.get(p)![i]));
        }
      }
      const qL = profileMean(zs + 2, zs + 1000, pz, pw);
      const qM = profileAt(zs + fz, pz, pw);
      if (qL !== null && qM !== null) wi = windex(fz / 1000, (k.t2[i] - 273.15) / (fz / 1000), qL, qM) ?? NaN;
    }
    wiA[i] = viento.wi[i] = wi;
    viento.v5[i] = Math.hypot(u.get(500)![i], v.get(500)![i]);
    const pf = perfilSur(k.u10[i], k.v10[i], zs, zw, uw, vw, 3000);
    if (pf) [viento.mu[i], viento.mv[i], viento.cu[i], viento.cv[i], viento.h3[i]] = [pf.mu, pf.mv, pf.cu, pf.cv, pf.srh];
    // Tornado: la base de la nube necesita la presión del suelo, por la altura de los niveles que lo rodean.
    let ps = 1000 * Math.exp((zw[0] - zs) / 8400);
    for (let n = 0; n < LV.length - 1; n++) if (zs >= zw[n] && zs < zw[n + 1]) ps = LV[n] * (LV[n + 1] / LV[n]) ** ((zs - zw[n]) / (zw[n + 1] - zw[n]));
    toA[i] = sh === null || !pf ? NaN : (tornadoSur(k.cape[i], lclM(k.t2[i] - 273.15, k.w2[i], ps), pf.srh, sh) ?? NaN);
  }
  return { cape: k.cape, ship: shipA, shear: shearA, gust: k.gust, precip: k.precip, fzl, lr75: lrA, shear01: sh1A, pwat: k.pwat, t2: k.t2.map((x) => x - 273.15), windex: wiA, tor: alrededor(toA), viento };
}

// ---------------------------------------------------------------- ECMWF
export function ecmwf(net: Net): ModelSource {
  const BASE = 'https://storage.googleapis.com/ecmwf-open-data';
  const url = (run: Date, h: number, ext: string) => {
    const hh = pad(run.getUTCHours());
    return `${BASE}/${ymd(run)}/${hh}z/ifs/0p25/oper/${ymd(run)}${hh}0000-${h}h-oper-fc.${ext}`;
  };
  const campos = async (run: Date, h: number, jobs: [string, number | undefined][]) => {
    const idx = await net.text(url(run, h, 'index'));
    if (!idx) throw new Error(`ECMWF: falta el paso ${h} h`);
    const entries = idx
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { param: string; levtype: string; levelist?: string; _offset: number; _length: number });
    const want = (param: string, lv?: number) => entries.find((e) => e.param === param && (lv === undefined ? e.levtype === 'sfc' : e.levtype === 'pl' && Number(e.levelist) === lv));
    const got = new Map<string, Float32Array>();
    const grib = url(run, h, 'grib2');
    await pool(jobs, 4, async ([param, lv]) => {
      const e = want(param, lv);
      if (!e) throw new Error(`ECMWF: falta ${param}${lv ?? ''}`);
      got.set(`${param}${lv ?? ''}`, sampleRegular(decodeGrib2(await net.bytes(grib, [e._offset, e._offset + e._length - 1]), regionLimit)));
    });
    return got;
  };
  return {
    id: 'ecmwf',
    name: 'ECMWF',
    capeKind: 'MU',
    steps: STEPS_3H.filter((h) => h > 0),
    sup: true,
    // Solo las corridas de 00 y 12 UTC: en el servidor chico, dos por día alcanzan para el potencial del día.
    everyH: 12,
    async latestRun(now) {
      for (const run of candidates(now, 12)) if (await net.text(url(run, 168, 'index'))) return run;
      return null;
    },
    async step(run, h) {
      const jobs: [string, number | undefined][] = [
        ['mucape', undefined], ['10fg', undefined], ['tp', undefined], ['sp', undefined], ['10u', undefined], ['10v', undefined], ['tcwv', undefined], ['2t', undefined], ['2d', undefined], ['msl', undefined], ['tcc', undefined],
        ...LV.map((p) => ['gh', p] as [string, number]),
        ...LV.filter((p) => p >= 500).map((p) => ['t', p] as [string, number]),
        ...QW_LV.map((p) => ['q', p] as [string, number]),
        ...WIND_LV.flatMap((p) => [['u', p], ['v', p]] as [string, number][]),
      ];
      const got = await campos(run, h, jobs);
      const lvMap = (p: string, lvs: number[], f = (x: number) => x) => new Map(lvs.map((l) => [l, got.get(`${p}${l}`)!.map(f)]));
      const z = lvMap('gh', LV);
      // Altura del suelo: donde la presión de los niveles iguala la de superficie (interpolando en ln p).
      const sp = got.get('sp')!;
      const ground = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const ps = sp[i] / 100;
        if (ps >= 1000) ground[i] = z.get(1000)![i] + 29.27 * 288 * Math.log(1000 / ps);
        else {
          let g = z.get(300)![i];
          for (let k = 0; k < LV.length - 1; k++)
            if (ps <= LV[k] && ps >= LV[k + 1]) {
              const f = Math.log(LV[k] / ps) / Math.log(LV[k] / LV[k + 1]);
              g = z.get(LV[k])![i] + f * (z.get(LV[k + 1])![i] - z.get(LV[k])![i]);
              break;
            }
          ground[i] = g;
        }
      }
      const t2 = got.get('2t')!, d2 = got.get('2d')!, tcc = got.get('tcc')!;
      const f = derive(
        { cape: got.get('mucape')!, gust: got.get('10fg')!, precip: got.get('tp')!.map((x) => x * 1000), ground, u10: got.get('10u')!, v10: got.get('10v')!, pwat: got.get('tcwv')!, t2: got.get('2t')!,
          w2: got.get('2d')!.map((td, i) => mixingRatioTd(td - 273.15, sp[i] / 100)) },
        z,
        lvMap('t', LV.filter((p) => p >= 500)),
        lvMap('q', QW_LV),
        lvMap('u', WIND_LV),
        lvMap('v', WIND_LV),
        null,
      );
      f.sup = {
        hu: d2.map((d, i) => humedadDe(t2[i] - 273.15, d - 273.15)),
        pr: got.get('msl')!.map((x) => x / 100),
        u: got.get('10u')!,
        v: got.get('10v')!,
        // Según la corrida viene de 0 a 1 o en %.
        nu: tcc.some((x) => x > 1.5) ? tcc : tcc.map((x) => x * 100),
      };
      return f;
    },
    lejos: {
      steps: STEPS_LEJOS,
      async step(run, h) {
        // Entre 93 y 144 h la ráfaga se llama «10fg3» (la más fuerte de las últimas 3 h).
        const raf = h > 90 && h <= 144 ? '10fg3' : '10fg';
        const g = await campos(run, h, [['mucape', undefined], [raf, undefined], ['tp', undefined], ['2t', undefined]]);
        return basico(g.get('mucape')!, g.get(raf)!, g.get('tp')!.map((x) => x * 1000), g.get('2t')!.map((x) => x - 273.15));
      },
    },
  };
}

// ---------------------------------------------------------------- GFS
export function gfs(net: Net): ModelSource {
  const BASE = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
  const url = (run: Date, h: number) => {
    const hh = pad(run.getUTCHours());
    return `${BASE}/gfs.${ymd(run)}/${hh}/atmos/gfs.t${hh}z.pgrb2.0p50.f${pad(h, 3)}`;
  };
  const campos = async (run: Date, h: number, jobs: [string, string][]) => {
    const idx = await net.text(`${url(run, h)}.idx`);
    if (!idx) throw new Error(`GFS: falta el paso ${h} h`);
    const lines = idx.trim().split('\n').map((l) => l.split(':'));
    const range = (key: string): [number, number] | null => {
      const k = lines.findIndex((p) => `${p[3]}:${p[4]}:${p[5]}`.startsWith(key));
      if (k < 0) return null;
      // El último mensaje del archivo no tiene «siguiente»: se pide de más (el servidor corta al final).
      return [Number(lines[k][1]), k + 1 < lines.length ? Number(lines[k + 1][1]) - 1 : Number(lines[k][1]) + 20_000_000];
    };
    // A las 24, 48 y 72 h el GFS lo escribe en días («0-1 day acc»).
    if (h > 0) jobs.push(['precip', h % 24 === 0 ? `APCP:surface:0-${h / 24} day acc` : `APCP:surface:0-${h} hour acc`]);
    const got = new Map<string, Float32Array>();
    const file = url(run, h);
    await pool(jobs, 4, async ([name, key]) => {
      const r = range(key);
      if (!r) throw new Error(`GFS: falta ${key}`);
      got.set(name, sampleRegular(decodeGrib2(await net.bytes(file, r))));
    });
    return got;
  };
  return {
    id: 'gfs',
    name: 'GFS',
    capeKind: 'MU',
    steps: STEPS_3H,
    everyH: 12,
    async latestRun(now) {
      for (const run of candidates(now, 12)) if (await net.text(`${url(run, 168)}.idx`)) return run;
      return null;
    },
    async step(run, h) {
      const jobs: [string, string][] = [
        ['cape', 'CAPE:255-0 mb above ground:'], ['gust', 'GUST:surface:'], ['fzl', 'HGT:0C isotherm:'], ['ground', 'HGT:surface:'],
        ['u10', 'UGRD:10 m above ground:'], ['v10', 'VGRD:10 m above ground:'], ['pwat', 'PWAT:entire atmosphere (considered as a single layer):'], ['t2', 'TMP:2 m above ground:'], ['q2', 'SPFH:2 m above ground:'],
        ...LV.map((p) => [`z${p}`, `HGT:${p} mb:`] as [string, string]),
        ...GFS_T_LV.map((p) => [`t${p}`, `TMP:${p} mb:`] as [string, string]),
        ...QW_LV.map((p) => [`q${p}`, `SPFH:${p} mb:`] as [string, string]),
        ...WIND_LV.flatMap((p) => [[`u${p}`, `UGRD:${p} mb:`], [`v${p}`, `VGRD:${p} mb:`]] as [string, string][]),
      ];
      const got = await campos(run, h, jobs);
      const m = (p: string, lvs: number[]) => new Map(lvs.map((l) => [l, got.get(`${p}${l}`)!]));
      return derive(
        { cape: got.get('cape')!, gust: got.get('gust')!, precip: got.get('precip') ?? new Float32Array(N), ground: got.get('ground')!, u10: got.get('u10')!, v10: got.get('v10')!, pwat: got.get('pwat')!, t2: got.get('t2')!, w2: got.get('q2')!.map(mixingRatio) },
        m('z', LV),
        m('t', GFS_T_LV),
        m('q', QW_LV),
        m('u', WIND_LV),
        m('v', WIND_LV),
        got.get('fzl')!,
      );
    },
    lejos: {
      steps: STEPS_LEJOS,
      async step(run, h) {
        const g = await campos(run, h, [['cape', 'CAPE:255-0 mb above ground:'], ['gust', 'GUST:surface:'], ['t2', 'TMP:2 m above ground:']]);
        return basico(g.get('cape')!, g.get('gust')!, g.get('precip')!, g.get('t2')!.map((x) => x - 273.15));
      },
    },
  };
}

// ---------------------------------------------------------------- ICON
export function icon(net: Net): ModelSource {
  const BASE = 'https://opendata.dwd.de/weather/nwp/v1/m/icon/p';
  const runDir = (run: Date) => `${run.toISOString().slice(0, 13)}%3A00`;
  const file = (v: string, run: Date, h: number, pa?: number) =>
    `${BASE}/${v}${pa ? `/lvt1/100/lv1/${pa}` : ''}/r/${runDir(run)}/s/PT${pad(h, 3)}H00M.grib2`;
  // La promesa, no el resultado: varios pasos a la vez piden la grilla una sola vez.
  let grid: Promise<{ idx: Int32Array; hsurf: Float32Array }> | null = null;
  const field = async (v: string, run: Date, h: number, pa?: number) => decodeGrib2(await net.bytes(file(v, run, h, pa))).values;

  const gridFor = (run: Date) =>
    (grid ??= (async () => {
      const [clat, clon, h] = await Promise.all(['CLAT', 'CLON', 'HSURF'].map((v) => field(v, run, 0)));
      const idx = nearestIndex(clat, clon);
      return { idx, hsurf: sampleIndex(h, idx) };
    })());

  return {
    id: 'icon',
    name: 'ICON',
    capeKind: 'ML',
    steps: STEPS_6H.filter((h) => h > 0),
    everyH: 12,
    async latestRun(now) {
      for (const run of candidates(now, 12)) {
        const list = await net.text(`${BASE}/VMAX_10M/r/${runDir(run)}/s/`);
        if (list?.includes('PT120H00M')) return run;
      }
      return null;
    },
    async step(run, h) {
      const g = await gridFor(run);
      const s = (vals: Float32Array) => sampleIndex(vals, g.idx);
      const one = async (v: string, pa?: number) => s(await field(v, run, h, pa));
      // De a 4, como los otros modelos: uno por uno era lo más lento de todo.
      const got = new Map<string, Float32Array>();
      const jobs: [string, number?][] = [['CAPE_ML'], ['VMAX_10M'], ['TOT_PREC'], ['HZEROCL'], ['U_10M'], ['V_10M'], ['TQV'], ['T_2M'], ...ICON_WIND_LV.flatMap((p) => [['U', p], ['V', p], ['FI', p]] as [string, number][])];
      await pool(jobs, 4, async ([k, p]) => void got.set(`${k}${p ?? ''}`, await one(k, p && p * 100)));
      const de = (k: string) => got.get(k)!, niv = (k: string) => new Map(ICON_WIND_LV.map((p) => [p, de(`${k}${p}`)]));
      const cape = de('CAPE_ML'), gust = de('VMAX_10M'), precip = de('TOT_PREC'), hz = de('HZEROCL'), u10 = de('U_10M'), v10 = de('V_10M'), pwat = de('TQV');
      const t2 = de('T_2M').map((x) => x - 273.15), u = niv('U'), v = niv('V');
      const z = new Map(ICON_WIND_LV.map((p) => [p, de(`FI${p}`).map((x) => x / G)]));
      const shear = new Float32Array(N), fzl = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const sh = shear06(u10[i], v10[i], g.hsurf[i], ICON_WIND_LV.map((p) => z.get(p)![i]), ICON_WIND_LV.map((p) => u.get(p)![i]), ICON_WIND_LV.map((p) => v.get(p)![i]));
        shear[i] = sh ?? NaN;
        fzl[i] = Math.max(0, hz[i] - g.hsurf[i]);
      }
      return { cape, ship: null, shear, gust, precip, fzl, lr75: null, shear01: null, pwat, t2, windex: null };
    },
    // Hasta 5 días: cada campo es un archivo de todo el mundo.
    lejos: {
      steps: [90, 96, 102, 108, 114, 120],
      async step(run, h) {
        const g = await gridFor(run);
        const uno = async (v: string) => sampleIndex(await field(v, run, h), g.idx);
        const [cape, raf, mm, t2] = await Promise.all(['CAPE_ML', 'VMAX_10M', 'TOT_PREC', 'T_2M'].map(uno));
        return basico(cape, raf, mm, t2.map((x) => x - 273.15));
      },
    },
  };
}
