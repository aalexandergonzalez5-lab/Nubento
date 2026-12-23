/**
 * Frentes marcados por meteorólogos, para guiar los nuestros: el boletín para navegantes del Servicio Meteorológico Nacional
 * argentino (METAREA VI, WWST01 SABM) y el de la Marina de Brasil (METAREA V, FQST01/02 SBBR). Son textos de difusión pública
 * y dan cada frente como una lista de coordenadas. Se bajan del servidor de telecomunicaciones de la NOAA, que los reparte.
 */
import { distanciaA, HORA_MS, type CartaHora, type Frente } from '../../../shared/sinoptica.ts';
import { alisar, frentes, largo, LARGO_MIN_KM, type Campos } from './carta.ts';
import { en, gradiente, PASO, lonDe, latDe, suavizar } from './grilla.ts';
import type { FuenteFrente, TipoFrente } from '../../../shared/sinoptica.ts';

export interface Guia {
  /** Hora del análisis (ms). */
  t: number;
  de: FuenteFrente;
  /** null: ocluido o en formación; el tipo lo decide el viento. */
  k: TipoFrente | null;
  p: [number, number][];
}
const BASE = 'https://tgftp.nws.noaa.gov/data/raw';
export const BOLETINES: { url: string; de: FuenteFrente }[] = [
  { url: `${BASE}/ww/wwst01.sabm..txt`, de: 'SMN' },
  { url: `${BASE}/fq/fqst02.sbbr..txt`, de: 'Marina de Brasil' },
  { url: `${BASE}/fq/fqst01.sbbr..txt`, de: 'Marina de Brasil' },
];

const DIA = 86_400_000;
/** El día `dd` a esa hora más cercano a `now` que no sea futuro. */
function fecha(dd: number, hh: number, mm: number, now: number): number | null {
  for (let k = 0; k < 28; k++) {
    const d = new Date(now - k * DIA);
    if (d.getUTCDate() !== dd) continue;
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), dd, hh, mm);
    if (t <= now) return t;
  }
  return null;
}

const COORD = String.raw`\d{1,2}(?:\.\d+)?\s?S\s?/?\s?\d{1,3}(?:\.\d+)?\s?W`;
const TIPOS: [RegExp, TipoFrente | null][] = [
  [/^(CFNT|COLD|FRENTE FRI)/, 'frio'],
  [/^(WFNT|WARM|FRENTE (CALI|CALID|QUENTE))/, 'caliente'],
  [/^(SFNT|STNRY|QSTNR|STATIONARY|FRENTE (SEMI)?-?ESTACION)/, 'quieto'],
];
const FRENTE = new RegExp(
  String.raw`(FRONTOGENESIS|FRONTOGENESE|CFNT|WFNT|OFNT|OCFNT|SFNT|(?:Q?STNRY?|COLD|WARM|OCCLUDED|OCLD|STATIONARY) (?:FRONT|FNT)|FRENTE (?:FRI[OA]|CALIENTE|CALIDO|QUENTE|OCLUIDO|OCLUSO|OCLUSA|(?:SEMI)?-?ESTACION[A-Z]*))\s*(?:EN|EM|AT|IN)?\s*(${COORD}(?:[\s,]*(?:AND|E|Y)?\s*${COORD})+)`,
  'g',
);

/** Los frentes del análisis de un boletín. [] si no trae o no se entiende la hora. */
export function leerBoletin(texto: string, de: FuenteFrente, now: number): Guia[] {
  const s = texto.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  let t: number | null = null, desde = -1;
  const smn = /(?:SINOPSIS GENERAL|GENERAL SYNOPSIS) (?:A LAS|AT) (\d{2}):?(\d{2}) ?UTC/.exec(s), cab = /SABM (\d{2})(\d{2})(\d{2})/.exec(s);
  const br = /(?:ANALISE DO TEMPO EM|WEATHER ANALYSIS AT) (\d{2})(\d{2})(\d{2})/.exec(s);
  if (smn && cab) {
    const sale = fecha(+cab[1], +cab[2], +cab[3], now + DIA / 4);
    // El análisis es anterior a la salida: 21 UTC en el boletín de las 00.
    if (sale !== null) t = Math.floor(sale / DIA) * DIA + (+smn[1] * 60 + +smn[2]) * 60_000;
    if (t !== null && t > sale!) t -= DIA;
    desde = smn.index;
  } else if (br) {
    t = fecha(+br[1], +br[2], +br[3], now);
    desde = br.index;
  }
  if (t === null) return [];
  // Hasta los hielos o el pronóstico: ahí los frentes ya no son del análisis.
  const resto = s.slice(desde), fin = resto.slice(20).search(/SEA ICE|HIELO|\b3 PARTE|PARTE TRES|PART (THREE|3)|FORECAST ISSUED/), sec = fin < 0 ? resto : resto.slice(0, fin + 20);
  return [...sec.matchAll(FRENTE)].flatMap((m) => {
    const p = [...m[2].matchAll(/(\d{1,2}(?:\.\d+)?)\s?S\s?\/?\s?(\d{1,3}(?:\.\d+)?)\s?W/g)].map((x): [number, number] => [-Number(x[2]), -Number(x[1])]);
    return p.length < 2 || p.some(([x, y]) => x < -100 || y < -75) ? [] : [{ t: t!, de, k: TIPOS.find(([r]) => r.test(m[1]))?.[1] ?? null, p }];
  });
}

/** Cuánto vale un trazado: a las 24 h ya hubo otros dos boletines. Para atrás, unas horas, si no hay uno anterior. */
export const VALE_H = 24, ANTES_H = 6;
/** Un frente avanza más lento que el viento a 1500 m que lo empuja. */
const EMPUJE = 0.75;
/** A esta distancia (km) o menos, un frente del modelo es el mismo que marcaron; el trazado se le acerca de a poco. */
const MISMO_KM = 350, ACERCA = 0.08;
const KM = 111.32;

/** Un punto cada ~60 km. */
function densa(p: [number, number][]): [number, number][] {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const [a, b] = p[i - 1], [c, d] = p[i], n = Math.max(1, Math.round(Math.hypot((c - a) * Math.cos((b * Math.PI) / 180), d - b) * KM / 60));
    for (let k = 1; k <= n; k++) out.push([a + ((c - a) * k) / n, b + ((d - b) * k) / n]);
  }
  return out;
}
const encima = (f: Frente, g: { p: [number, number][] }) => f.p.filter(([x, y]) => distanciaA(g.p, x, y).km < MISMO_KM).length >= f.p.length / 2;

/** Lo que queda de un frente del modelo lejos de los marcados: puede seguir más allá de la punta. */
function sinPisar(f: Frente, m: Frente[]): Frente[] {
  const tr: [number, number][][] = [[]];
  for (const x of densa(f.p)) {
    if (m.some((o) => distanciaA(o.p, ...x).km < MISMO_KM)) tr.push([]);
    else tr.at(-1)!.push(x);
  }
  if (tr.length === 1) return [f];
  return tr.filter((p) => p.length > 1 && largo(p) >= LARGO_MIN_KM).map((p) => ({ ...f, p: alisar(p, 0) }));
}

/** Hacia qué lado (−1, 1) queda el aire cálido del recorrido, y el viento que empuja cada punto hacia la izquierda (m/s). */
function empuje(p: [number, number][], c: Pick<Campos, 'u' | 'v'>) {
  const n = p.map((_, i) => {
    const a = p[Math.max(0, i - 2)], b = p[Math.min(p.length - 1, i + 2)], dx = (b[0] - a[0]) * Math.cos((p[i][1] * Math.PI) / 180), dy = b[1] - a[1], h = Math.hypot(dx, dy) || 1;
    return [-dy / h, dx / h] as const;
  });
  const v = p.map(([x, y], i) => en(c.u, ...celda(x, y)) * n[i][0] + en(c.v, ...celda(x, y)) * n[i][1]);
  // Parejo a lo largo: un frente no se parte porque el viento cambie en un punto.
  const s = v.map((_, i) => {
    const w = v.slice(Math.max(0, i - 4), i + 5);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
  return { n, s, medio: s.reduce((a, b) => a + b, 0) / s.length };
}
const celda = (lon: number, lat: number): [number, number] => [(lon - lonDe(0)) / PASO, (latDe(0) - lat) / PASO];

/** De un boletín: la línea fina y con el aire cálido a la izquierda. */
function orientar(g: Guia, c: Campos): Frente {
  const p = alisar(densa(g.p)), e = empuje(p, c);
  let k = g.k, izq: boolean;
  // El frente frío va hacia el aire cálido; el cálido, hacia el frío. Si no se sabe, lo dice el cambio de temperatura.
  if (k === 'frio') izq = e.medio >= 0;
  else if (k === 'caliente') izq = e.medio <= 0;
  else {
    const [gx, gy] = gradiente(suavizar(c.tw, 9));
    izq = p.reduce((s, [x, y], i) => s + en(gx, ...celda(x, y)) * e.n[i][0] + en(gy, ...celda(x, y)) * e.n[i][1], 0) >= 0;
    const m = izq ? e.medio : -e.medio;
    k ??= m > 2 ? 'frio' : m < -2 ? 'caliente' : 'quieto';
  }
  return { k, p: izq ? p : p.reverse(), de: g.de, en: g.t };
}

/** Mueve un frente una hora (`dir` −1: para atrás) con el viento del modelo, y lo acerca al del modelo si hay uno cerca. */
function mover(f: Frente, c: Campos, dir: 1 | -1, modelo: Frente[]): Frente {
  const e = empuje(f.p, c), otros = modelo.filter((m) => encima(m, f) || encima(f, m));
  const p = f.p.map(([x, y], i): [number, number] => {
    // Un frente frío no retrocede ni uno cálido avanza al revés: a lo sumo se queda quieto.
    const v = (f.k === 'frio' ? Math.max(0, e.s[i]) : f.k === 'caliente' ? Math.min(0, e.s[i]) : e.s[i] / 3) * EMPUJE * 3.6 * dir;
    let dx = e.n[i][0] * v, dy = e.n[i][1] * v;
    if (dir > 0 && otros.length) {
      const d = otros.map((o) => distanciaA(o.p, x, y)).sort((a, b) => a.km - b.km)[0];
      if (d.km < MISMO_KM) {
        const r = (d.rumbo * Math.PI) / 180;
        dx += Math.sin(r) * d.km * ACERCA;
        dy += Math.cos(r) * d.km * ACERCA;
      }
    }
    return [x + dx / (KM * Math.cos((y * Math.PI) / 180)), y + dy / KM];
  });
  return { ...f, p: alisar(densa(p), 1) };
}

/**
 * Pone los frentes marcados en las cartas que corresponden y saca los del modelo que son el mismo. `campos` da los de cada
 * carta (en orden, una por hora); `previos`: los que ya venían moviéndose de la corrida anterior, a la hora de la primera.
 */
export function guiar(hs: CartaHora[], campos: (i: number) => Campos, guias: Guia[], previos: Frente[] = []): CartaHora[] {
  if (!guias.length && !previos.length) return hs;
  const de = (f: { de?: FuenteFrente }) => f.de!, marcados: Frente[][] = hs.map(() => []);
  const tiempos = [...new Set(guias.map((g) => `${g.t}|${g.de}`))].map((x) => ({ t: Number(x.split('|')[0]), de: x.split('|')[1] as FuenteFrente })).sort((a, b) => a.t - b.t);
  const flojos = new Map<number, Frente[]>();
  const modelo = (i: number) => flojos.get(i) ?? (flojos.set(i, frentes(campos(i), true)), flojos.get(i)!);
  const adelante = (fs: Frente[], i0: number, fin: number) => {
    let x = fs;
    for (let i = i0; i < hs.length && hs[i].t < fin; i++) {
      if (i > i0) x = x.map((f) => mover(f, campos(i), 1, modelo(i)));
      x = x.filter((f) => hs[i].t - f.en! <= VALE_H * HORA_MS);
      if (!x.length) return;
      marcados[i].push(...x);
    }
  };
  const sigue = (t: number, f: FuenteFrente) => tiempos.find((x) => x.de === f && x.t > t)?.t ?? Infinity;
  for (const f of previos) if (!tiempos.some((x) => x.de === de(f) && x.t <= hs[0].t)) adelante([f], 0, sigue(f.en!, de(f)));
  for (const { t, de: d } of tiempos) {
    const i0 = hs.findIndex((h) => h.t >= t);
    if (i0 < 0 || hs[i0].t - t > HORA_MS) continue;
    const fs = guias.filter((g) => g.t === t && g.de === d).map((g) => orientar(g, campos(i0)));
    adelante(fs, i0, sigue(t, d));
    // Si no hay nada anterior de ese servicio, las horas de antes salen de llevarlo para atrás.
    if (tiempos.some((x) => x.de === d && x.t < t) || previos.some((f) => f.de === d)) continue;
    let x = fs;
    for (let i = i0 - 1; i >= 0 && t - hs[i].t <= ANTES_H * HORA_MS; i--) marcados[i].push(...(x = x.map((f) => mover(f, campos(i), -1, []))));
  }
  return hs.map((h, i) => {
    // Si los dos servicios marcan el mismo, vale el del SMN.
    const m = marcados[i].filter((f) => f.de === 'SMN' || !marcados[i].some((o) => o.de === 'SMN' && encima(f, o)));
    return m.length ? { ...h, frentes: [...m, ...h.frentes.flatMap((f) => sinPisar(f, m))] } : h;
  });
}
