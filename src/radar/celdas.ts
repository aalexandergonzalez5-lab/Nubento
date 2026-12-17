/**
 * Datos de cada tormenta que sigue el seguimiento (nowcast): rayos por minuto, **salto de rayos**, y lo que calcula el
 * OHMC con el volumen completo del radar (tope del eco, y la probabilidad y el tamaño de granizo de Nubento).
 *
 * Salto de rayos (lightning jump, Schultz y otros 2009, algoritmo «2σ»):
 *  - Se cuentan los rayos de la tormenta cada 2 min → ritmo FR (rayos/min).
 *  - DFRDT = cuánto cambió el ritmo de un tramo al siguiente (rayos/min²).
 *  - Hay salto si el último DFRDT supera 2 veces el desvío estándar (σ) de los 5 anteriores (los 10 min previos) y
 *    el ritmo es de al menos JUMP_MIN_RATE.
 *  - Un salto suele adelantarse 10–30 min al granizo, viento fuerte o tornado en superficie: es un aviso de que la
 *    tormenta se está intensificando, no una garantía.
 * Los rayos son del satélite GOES-19 (GLM), que ve algo menos que las redes en tierra: por eso el ritmo mínimo es
 * menor que el de Schultz (10/min con redes LMA). La tormenta se mueve: cada rayo se compara con dónde estaba la
 * tormenta a esa hora (con su velocidad del seguimiento).
 */
import type { LightningResponse } from '../../shared/rayos.ts';
import type { RadarTopsResponse, StormCore } from '../../shared/radar.ts';

export const BIN_MIN = 2;
/** Tramos de 2 min que se miran (20 min): 5 de historia + el actual, y unos tramos más para ver saltos recientes. */
export const BINS = 10;
/** Ritmo mínimo (rayos/min) para que un aumento cuente como salto. */
export const JUMP_MIN_RATE = 5;
/** Error de ubicación del GLM (km): se suma al radio de la tormenta. */
const GLM_KM = 6;
const MIN = 60_000;

export interface CellRef {
  lon: number;
  lat: number;
  /** Velocidad y rumbo (0° = norte) del seguimiento. */
  kmh: number;
  heading: number;
  /** Radio (km) en que se cuentan los rayos. */
  rKm: number;
  /** Hora a la que está esa posición (la del barrido). */
  t: number;
}

export interface Jump {
  /** Fin del tramo de 2 min en que saltó (ms). */
  at: number;
  /** Ritmo en ese tramo y aumento (rayos/min y rayos/min²). */
  rate: number;
  dfrdt: number;
  sigma: number;
}

export interface CellLightning {
  /** Ritmo (rayos/min) de cada tramo de 2 min, del más viejo al más nuevo. */
  rates: number[];
  /** Fin del último tramo (ms). */
  end: number;
  /** El salto más reciente de los últimos 10 min (null: ninguno). */
  jump: Jump | null;
  /** Se tienen todos los rayos de los 20 min (si no, el salto no se puede evaluar). */
  complete: boolean;
}

export interface CellStorm {
  /** Tope del eco más alto cerca (m s.n.m. si se pudo, si no sobre el radar). */
  topM: number | null;
  poh: number | null;
  meshMm: number | null;
  /** Hora del volumen del OHMC (ms). */
  t: number;
}

/** Dónde está la tormenta a la hora `t` (lon, lat), moviéndola con su velocidad. */
export function cellAt(c: CellRef, t: number): [number, number] {
  const km = (c.kmh / 60) * ((t - c.t) / MIN);
  const h = (c.heading * Math.PI) / 180;
  return [c.lon + (km * Math.sin(h)) / (111.32 * Math.cos((c.lat * Math.PI) / 180)), c.lat + (km * Math.cos(h)) / 110.57];
}

const kmBetween = (lon1: number, lat1: number, lon2: number, lat2: number) =>
  Math.hypot((lon1 - lon2) * 111.32 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), (lat1 - lat2) * 110.57);

/**
 * Ritmo de rayos por tormenta, cada 2 min, hasta `end`. Cada rayo cuenta para UNA tormenta: la más cercana (a esa
 * hora) dentro de su radio. `flashes`: [lon, lat, hora en ms].
 */
export function cellRates(flashes: [number, number, number][], cells: CellRef[], end: number): number[][] {
  const counts = cells.map(() => new Array<number>(BINS).fill(0));
  const from = end - BINS * BIN_MIN * MIN;
  for (const [lon, lat, t] of flashes) {
    if (t <= from || t > end) continue;
    let best = -1;
    let bd = Infinity;
    cells.forEach((c, i) => {
      const [x, y] = cellAt(c, t);
      const d = kmBetween(lon, lat, x, y);
      if (d <= c.rKm && d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best < 0) continue;
    const b = Math.min(BINS - 1, Math.floor((t - from) / (BIN_MIN * MIN)));
    counts[best][b]++;
  }
  return counts.map((c) => c.map((n) => n / BIN_MIN));
}

/** El salto más reciente (2σ) en una serie de ritmos de tramos de 2 min. null: no hubo (o falta historia). */
export function lightningJump(rates: number[], end: number): Jump | null {
  const d = rates.slice(1).map((r, i) => (r - rates[i]) / BIN_MIN);
  // d[k] es el cambio que termina en el tramo k+1. Para evaluarlo hacen falta los 5 cambios anteriores.
  for (let k = d.length - 1; k >= 5; k--) {
    const hist = d.slice(k - 5, k);
    const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
    const sigma = Math.sqrt(hist.reduce((a, b) => a + (b - mean) ** 2, 0) / hist.length);
    const rate = rates[k + 1];
    if (rate >= JUMP_MIN_RATE && d[k] > 0 && d[k] > 2 * sigma) {
      return { at: end - (rates.length - 1 - (k + 1)) * BIN_MIN * MIN, rate, dfrdt: d[k], sigma };
    }
  }
  return null;
}

/** Lo del OHMC más cerca de la tormenta: el tope más alto y el granizo más probable de sus núcleos. */
export function stormFromCores(tops: RadarTopsResponse, c: CellRef): CellStorm | null {
  // El registro más nuevo de cada radar.
  const latest = new Map<string, (typeof tops.records)[number]>();
  for (const r of tops.records) if (!latest.has(r.radar) || latest.get(r.radar)!.time < r.time) latest.set(r.radar, r);
  let out: CellStorm | null = null;
  for (const r of latest.values()) {
    const t = Date.parse(r.time);
    if (Math.abs(t - c.t) > 20 * MIN) continue;
    const [x, y] = cellAt(c, t);
    const near: StormCore[] = r.cores.filter((k) => kmBetween(k.lon, k.lat, x, y) <= c.rKm);
    if (!near.length) continue;
    out ??= { topM: null, poh: null, meshMm: null, t };
    for (const k of near) {
      const top = k.hail?.top ?? k.topM;
      if (top !== null && top !== undefined && (out.topM === null || top > out.topM)) out.topM = top;
      if (k.hail && (out.poh === null || k.hail.poh > out.poh)) out.poh = k.hail.poh;
      if (k.hail && (out.meshMm === null || k.hail.mesh > out.meshMm)) out.meshMm = k.hail.mesh;
    }
  }
  return out;
}

/** Texto corto de los rayos de una tormenta, para la etiqueta del mapa: "12 rayos/min, sube" o "SALTO DE RAYOS · 14/min". */
export function badgeText(l: CellLightning | null): string {
  if (!l) return '';
  const now = l.rates.at(-1) ?? 0;
  // Sin el símbolo del rayo: las letras del mapa base no lo traen.
  if (l.jump && l.end - l.jump.at <= 10 * MIN) return `SALTO DE RAYOS · ${fmtRate(now)}/min`;
  if (now < 1) return '';
  const before = l.rates.at(-3) ?? now;
  // Sin flechas: las letras del mapa base tampoco las traen.
  const arrow = now > before * 1.5 + 1 ? ', sube' : now < before / 1.5 - 1 ? ', baja' : '';
  return `${fmtRate(now)} rayos/min${arrow}`;
}

const fmtRate = (r: number) => (r < 10 ? r.toLocaleString('es-AR', { maximumFractionDigits: 1 }) : String(Math.round(r)));

/** Pide (con caché corta) los rayos de los últimos 30 min y los núcleos del OHMC de los radares. */
export class CellData {
  private ray: { at: number; d: LightningResponse } | null = null;
  private tops: { at: number; key: string; d: RadarTopsResponse } | null = null;
  private pending: Promise<void> | null = null;

  /** Rayos [lon, lat, ms] y desde cuándo están completos (ms), o null si no hay datos. */
  flashes(): { list: [number, number, number][]; coveredFrom: number; latest: number } | null {
    const d = this.ray?.d;
    if (!d?.latest) return null;
    const latest = Date.parse(d.latest);
    return { list: d.flashes.map(([lon, lat, s]) => [lon, lat, latest - s * 1000]), coveredFrom: d.coveredFrom ? Date.parse(d.coveredFrom) : latest, latest };
  }

  topes(): RadarTopsResponse | null {
    return this.tops?.d ?? null;
  }

  /** Actualiza lo que esté viejo (más de 60 s). Devuelve true si cambió algo. */
  async refresh(radars: string): Promise<boolean> {
    if (this.pending) {
      await this.pending;
      return false;
    }
    const now = Date.now();
    let changed = false;
    this.pending = (async () => {
      const jobs: Promise<void>[] = [];
      if (!this.ray || now - this.ray.at > 60_000)
        jobs.push(
          fetch('/api/rayos?min=30')
            .then((r) => (r.ok ? (r.json() as Promise<LightningResponse>) : null))
            .then((d) => {
              if (d) {
                this.ray = { at: now, d };
                changed = true;
              }
            })
            .catch(() => undefined),
        );
      if (radars && (!this.tops || this.tops.key !== radars || now - this.tops.at > 60_000))
        jobs.push(
          fetch(`/api/radar/topes?radares=${encodeURIComponent(radars)}`)
            .then((r) => (r.ok ? (r.json() as Promise<RadarTopsResponse>) : null))
            .then((d) => {
              if (d) {
                this.tops = { at: now, key: radars, d };
                changed = true;
              }
            })
            .catch(() => undefined),
        );
      await Promise.all(jobs);
    })().finally(() => (this.pending = null));
    await this.pending;
    return changed;
  }
}

/** La tormenta del seguimiento como referencia para contar rayos: radio = media caja + error del GLM. */
export function cellRefOf(t: { lon: number; lat: number; kmh: number; heading: number; box: [number, number, number, number] }, time: number): CellRef {
  const w = (t.box[2] - t.box[0]) * 111.32 * Math.cos((t.lat * Math.PI) / 180);
  const h = (t.box[3] - t.box[1]) * 110.57;
  return { lon: t.lon, lat: t.lat, kmh: t.kmh, heading: t.heading, t: time, rKm: Math.max(w, h) / 2 + GLM_KM };
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

/** Párrafo de los datos de la tormenta para el panel del punto tocado (HTML sin datos del usuario). */
export function cellHtml(l: CellLightning | null | undefined, s: CellStorm | null | undefined): string {
  const parts: string[] = [];
  if (l) {
    const now = l.rates.at(-1) ?? 0;
    const before = l.rates.at(-6);
    let txt = now < 0.5 && !(before && before >= 0.5) ? 'sin rayos en los últimos minutos' : `<strong>${fmtRate(now)} rayos/min</strong>${before !== undefined ? ` (hace 10 min: ${fmtRate(before)}/min)` : ''}`;
    if (l.jump)
      txt += `. <strong class="warn">Salto de rayos</strong> a las ${hhmm(l.jump.at)}: el ritmo subió de golpe, a ${fmtRate(l.jump.rate)}/min. Suele adelantarse 10–30 min a granizo, viento fuerte o un tornado: la tormenta se está intensificando`;
    else if (!l.complete) txt += ' · falta parte de los últimos 20 min de rayos: el salto no se puede evaluar todavía';
    parts.push(`Rayos: ${txt}.`);
  }
  if (s) {
    const bits: string[] = [];
    if (s.topM !== null) bits.push(`tope del eco ~${(s.topM / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km`);
    if (s.poh !== null && s.poh >= 0.3) bits.push(`granizo: probabilidad ${Math.round(s.poh * 10) * 10} %${s.meshMm !== null && s.meshMm >= 5 ? `, tamaño ~${(s.meshMm / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })} cm` : ''}`);
    if (bits.length) parts.push(`OHMC (volumen de las ${hhmm(s.t)}): ${bits.join(' · ')}.`);
  }
  return parts.join('<br>');
}
