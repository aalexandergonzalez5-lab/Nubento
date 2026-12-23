/**
 * Tormentas vistas por satélite, una por una, en todo el recorte (también Chile, Uruguay, Paraguay y el sur de Brasil,
 * donde casi no hay radar). Todo sale del GOES-19 (ABI y GLM), con la tropopausa y el viento del GFS para los topes.
 *
 * - **Nube de tormenta**: zona continua del infrarrojo (canal 13) a **235 K (−38 °C) o menos**, el umbral de ForTraCC
 *   (Vila y otros 2008, Weather and Forecasting 23:233–245; lo usa el INPE en Brasil). Se cuenta como **tormenta**
 *   solo si tiene rayos del GLM en los últimos 10 min (si hay rayos, hay truenos).
 * - **Seguimiento**: la misma tormenta en la imagen anterior es la que más se superpone con ella (ForTraCC:
 *   superposición de áreas entre imágenes seguidas). El movimiento se da solo si la relación es uno a uno (si se
 *   unieron o se partieron, el centro salta y la velocidad no sería real).
 * - **Señales de tormenta severa** (cada una con su método publicado):
 *   · tope que sobresale (Bedka y otros 2010, shared/topes.ts);
 *   · U/V fría junto a ese tope (shared/topes.ts);
 *   · salto de rayos (Schultz y otros 2009, «2σ», shared/salto-rayos.ts) con los rayos de la tormenta.
 * - Datos que acompañan, sin umbral propio: enfriamiento del tope más frío (la nube que se enfría está creciendo;
 *   Adler y Fenn 1979 lo relacionaron con corrientes ascendentes más fuertes, citado por Cintineo y otros 2013),
 *   rayos por minuto, megarrayos (largos.ts), y la inestabilidad (CAPE) medida en el cielo despejado más cercano.
 *
 * Qué puede traer (granizo, ráfagas, supercelda) se calcula aparte, con los modelos: shared/peligros.ts.
 */
import { SAT_GRID, satTemp } from '../../../shared/satelite.ts';
import { BIN_MIN, BINS, lightningJump } from '../../../shared/salto-rayos.ts';
import type { OtResponse } from '../../../shared/topes.ts';
import type { LongFlashesResponse } from '../../../shared/rayos.ts';
import type { Peligros } from '../../../shared/peligros.ts';
import { medir, tipoDe } from '../../../shared/tipo-tormenta.ts';
import { celdasRayos } from '../../celdas-rayos.ts';
import { cercaDe, esGrande } from '../../geo/buscar.ts';
import type { SatStorm, SatStormsResponse } from '../../../shared/tormentas-sat.ts';
import type { Flash } from '../glm/parse.ts';
import { partesDe } from './partes.ts';
import { envolvente, zonasDe } from './zona.ts';
import { placeAt } from '../../geo/zonas.ts';

export const STORM_MAX_K = 235;
/** Tamaño mínimo para listar una tormenta (celdas de ~2,5 km): menos es ruido del borde de una nube. */
const MIN_CELLS = 12;
/** Argentina se barre ~7,5 min después del inicio de la imagen. */
const SCAN_OFFSET_MS = 7.5 * 60_000;
const MIN = 60_000;
/** Los rayos se asignan a la tormenta si caen en su nube o a menos de ~7,5 km (3 celdas; error del GLM). */
const FLASH_PAD = 3;
const MAX_STORMS = 80;
/**
 * Tamaño de complejo convectivo de mesoescala (Maddox 1980): escudo de nubes a −32 °C o menos de 100 000 km² o más.
 * La nube a −38 °C está dentro de la de −32 °C: si ya mide eso, el escudo de −32 °C también. (Maddox pide además que
 * dure y tenga forma redondeada: acá solo se dice que tiene ese tamaño.)
 */
const MCC_KM2 = 100_000;

export interface StormsSat {
  irFrame(id: string): { time: number; ir: Uint8Array } | null;
  frames(): { frames: { id: string; time: string }[] };
}
export interface StormsDeps {
  tops(id: string): OtResponse;
  flashesBetween(from: number, to: number): Flash[] | null;
  longFlashes(): LongFlashesResponse | null;
  dsi(lon: number, lat: number): { cape: number; li: number; time: string } | null;
  /** Qué puede traer, juntando la tormenta con los modelos. `topK`: su tope más frío (K). */
  peligros?(s: SatStorm, topK: number, t: number, r?: number): Peligros;
  /** El ambiente de los modelos donde está: cortante 0–6 km y viento en 250 hPa (m/s). */
  ambiente?(lon: number, lat: number): { shear: number | null; alto: { u: number; v: number } | null };
}

interface Comp {
  n: number;
  minK: number;
  minAt: number;
  sx: number;
  sy: number;
  cells: Int32Array;
}

interface Labeled {
  time: number;
  lab: Int32Array;
  comps: Comp[];
  /** Id de seguimiento de cada componente y desde cuándo se la ve. */
  track: number[];
  since: number[];
  /** Imagen anterior con la que se siguió (null: ninguna; si después llega, se vuelve a seguir). */
  prevId: string | null;
}

const g = SAT_GRID;
const lonOf = (k: number) => g.w + ((k % g.W) + 0.5) * g.step;
const latOf = (k: number) => g.n - (Math.floor(k / g.W) + 0.5) * g.step;
const KM = 111.32;

/** Zonas continuas (4 vecinos) a 235 K o menos. */
export function label(ir: Uint8Array): { lab: Int32Array; comps: Comp[] } {
  const lab = new Int32Array(ir.length).fill(-1);
  const comps: Comp[] = [];
  const stack = new Int32Array(ir.length);
  const cold = (k: number) => ir[k] !== 0 && satTemp(ir[k]) <= STORM_MAX_K;
  for (let s = 0; s < ir.length; s++) {
    if (lab[s] !== -1 || !cold(s)) continue;
    const id = comps.length;
    let top = 0, n = 0, minK = Infinity, minAt = s, sx = 0, sy = 0;
    const cells: number[] = [];
    stack[top++] = s;
    lab[s] = id;
    while (top) {
      const k = stack[--top];
      cells.push(k);
      n++;
      const t = satTemp(ir[k]);
      if (t < minK) (minK = t), (minAt = k);
      sx += lonOf(k);
      sy += latOf(k);
      const i = k % g.W;
      const nb = [i > 0 ? k - 1 : -1, i < g.W - 1 ? k + 1 : -1, k - g.W, k + g.W];
      for (const q of nb) {
        if (q < 0 || q >= ir.length || lab[q] !== -1 || !cold(q)) continue;
        lab[q] = id;
        stack[top++] = q;
      }
    }
    comps.push({ n, minK, minAt, sx, sy, cells: Int32Array.from(cells) });
  }
  return { lab, comps };
}

export class SatStorms {
  private sat: StormsSat;
  private deps: StormsDeps;
  private labeled = new Map<string, Labeled>();
  private cache = new Map<string, SatStormsResponse>();
  private nextTrack: number;

  /** `primero`: desde qué número se cuentan las tormentas (que no se repitan con las guardadas antes de reiniciar). */
  constructor(sat: StormsSat, deps: StormsDeps, primero = 1) {
    this.nextTrack = primero;
    this.sat = sat;
    this.deps = deps;
  }

  /** Las imágenes en orden; se etiquetan (y se siguen) de la más vieja a la pedida. */
  private labelUpTo(id: string): Labeled | null {
    const frames = this.sat.frames().frames;
    const idx = frames.findIndex((f) => f.id === id);
    if (idx < 0) return null;
    // Se siguen como mucho las últimas 12 imágenes (2 h): alcanza para la edad y no gasta de más.
    // Si una se vuelve a seguir, las siguientes también (heredan sus ids).
    let dirty = false;
    for (let i = Math.max(0, idx - 12); i <= idx; i++) {
      const f = frames[i];
      const prevId = i > 0 && this.labeled.has(frames[i - 1].id) ? frames[i - 1].id : null;
      const had = this.labeled.get(f.id);
      // Ya seguida con la anterior que corresponde: nada que hacer. (Al arrancar, las imágenes llegan de la más nueva a
      // la más vieja: una que se siguió sin anterior se vuelve a seguir cuando la anterior llega.)
      if (had && !dirty && (had.prevId === prevId || !prevId)) continue;
      dirty = true;
      const fr = this.sat.irFrame(f.id);
      if (!fr) continue;
      const { lab, comps } = had?.lab.length ? { lab: had.lab, comps: had.comps } : label(fr.ir);
      const prev = prevId ? this.labeled.get(prevId)! : null;
      // La etiqueta de la anterior se libera para ahorrar memoria: si hace falta de nuevo, se vuelve a calcular igual.
      if (prev && !prev.lab.length) {
        const pf = this.sat.irFrame(prevId!);
        if (pf) prev.lab = label(pf.ir).lab;
      }
      const track = comps.map(() => 0);
      const since = comps.map(() => fr.time);
      if (prev && prev.lab.length && fr.time - prev.time <= 21 * MIN) {
        // La de antes que más se superpone hereda el seguimiento; si una se partió, la parte más grande lo hereda.
        const best = comps.map((c) => {
          const cnt = new Map<number, number>();
          for (const k of c.cells) {
            const p = prev.lab[k];
            if (p >= 0) cnt.set(p, (cnt.get(p) ?? 0) + 1);
          }
          let bp = -1, bn = 0;
          for (const [p, n] of cnt) if (n > bn) (bn = n), (bp = p);
          return bp;
        });
        const taken = new Map<number, number>();
        comps.forEach((c, ci) => {
          const p = best[ci];
          if (p < 0) return;
          const other = taken.get(p);
          if (other === undefined || comps[other].n < c.n) taken.set(p, ci);
        });
        for (const [p, ci] of taken) {
          track[ci] = prev.track[p];
          since[ci] = prev.since[p];
        }
      }
      for (let ci = 0; ci < comps.length; ci++) if (!track[ci]) track[ci] = this.nextTrack++;
      this.labeled.set(f.id, { time: fr.time, lab, comps, track, since, prevId });
      // La etiqueta de cada celda (~7 MB) solo hace falta para la imagen siguiente.
      if (prev && i < idx - 1) prev.lab = new Int32Array(0);
    }
    // En memoria, la etiqueta completa solo de la pedida y la anterior; de las demás, sus tormentas.
    const keep = new Set(frames.slice(Math.max(0, idx - 1), idx + 1).map((x) => x.id));
    for (const [k, v] of this.labeled) if (!keep.has(k)) v.lab = new Int32Array(0);
    while (this.labeled.size > 14) this.labeled.delete(this.labeled.keys().next().value!);
    const L = this.labeled.get(id) ?? null;
    // Se liberó al mirar otra imagen: se vuelve a calcular (da lo mismo). Sin esto, esa imagen quedaba sin tormentas.
    if (L && !L.lab.length) {
      const fr = this.sat.irFrame(id);
      if (fr) L.lab = label(fr.ir).lab;
    }
    return L;
  }

  get(id: string | null): SatStormsResponse {
    const frames = this.sat.frames().frames;
    const fid = id ?? frames[frames.length - 1]?.id ?? null;
    const base: SatStormsResponse = { generatedAt: new Date().toISOString(), frame: fid, time: null, flashesFrom: null, storms: [], reason: null };
    if (!fid) return { ...base, reason: 'todavía no hay imagen del satélite' };
    const fr = this.sat.irFrame(fid);
    if (!fr) return { ...base, frame: null, reason: 'todavía no hay imagen del satélite' };
    const scan = fr.time + SCAN_OFFSET_MS;
    const lf = this.deps.longFlashes();
    const key = `${fid}|${Math.floor(Date.now() / MIN)}|${lf?.latest ?? ''}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const L = this.labelUpTo(fid);
    if (!L || !L.lab.length) return { ...base, reason: 'no se pudo leer la imagen' };
    base.time = new Date(scan).toISOString();
    // Rayos de los 20 min hasta el barrido (para el salto hacen falta 20 min; para el ritmo, los últimos 10).
    const from = scan - BINS * BIN_MIN * MIN;
    const flashes = this.deps.flashesBetween(from, scan);
    const recent = flashes ?? this.deps.flashesBetween(scan - 10 * MIN, scan);
    base.flashesFrom = flashes ? new Date(from).toISOString() : recent ? new Date(scan - 10 * MIN).toISOString() : null;
    const compAt = (lon: number, lat: number, pad: number): number => {
      const ci = Math.floor((lon - g.w) / g.step), cj = Math.floor((g.n - lat) / g.step);
      if (ci < 0 || cj < 0 || ci >= g.W || cj >= g.H) return -1;
      const c0 = L.lab[cj * g.W + ci];
      if (c0 >= 0 || !pad) return c0;
      // El más cercano dentro del margen.
      for (let r = 1; r <= pad; r++)
        for (let dj = -r; dj <= r; dj++)
          for (let di = -r; di <= r; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            const i = ci + di, j = cj + dj;
            if (i < 0 || j < 0 || i >= g.W || j >= g.H) continue;
            const c = L.lab[j * g.W + i];
            if (c >= 0) return c;
          }
      return -1;
    };
    // Rayos por tormenta, en tramos de 2 min.
    const bins = new Map<number, number[]>();
    const n10 = new Map<number, number>();
    const suyos = new Map<number, Flash[]>();
    for (const x of flashes ?? recent ?? []) {
      const c = compAt(x.lon, x.lat, FLASH_PAD);
      if (c < 0 || L.comps[c].n < MIN_CELLS) continue;
      if (x.t >= scan - 10 * MIN) n10.set(c, (n10.get(c) ?? 0) + 1);
      const v = suyos.get(c);
      if (v) v.push(x);
      else suyos.set(c, [x]);
      if (!flashes) continue;
      let b = bins.get(c);
      if (!b) bins.set(c, (b = new Array(BINS).fill(0)));
      b[Math.min(BINS - 1, Math.max(0, Math.floor((x.t - from) / (BIN_MIN * MIN))))]++;
    }
    // Topes que sobresalen y U/V fría de esta imagen.
    const ots = new Map<number, OtResponse['tops']>();
    for (const t of this.deps.tops(fid).tops) {
      const c = compAt(t.lon, t.lat, 0);
      if (c < 0) continue;
      let a = ots.get(c);
      if (!a) ots.set(c, (a = []));
      a.push(t);
    }
    // Megarrayos de los 10 min hasta el barrido.
    const megas = new Map<number, number[]>();
    for (const m of lf?.flashes ?? []) {
      const t = Date.parse(m.t);
      if (m.km < (lf?.megaKm ?? 100) || t < scan - 10 * MIN || t > scan + MIN) continue;
      const c = compAt(m.lon, m.lat, FLASH_PAD);
      if (c < 0) continue;
      let a = megas.get(c);
      if (!a) megas.set(c, (a = []));
      a.push(m.km);
    }
    // La imagen anterior (para el enfriamiento y el movimiento).
    const fi = frames.findIndex((f) => f.id === fid);
    const prev = fi > 0 ? this.labeled.get(frames[fi - 1].id) ?? null : null;
    const live = Date.now() - scan < 35 * MIN;
    const storms: SatStorm[] = [];
    for (const [c, n] of n10) {
      const comp = L.comps[c];
      const cos = Math.cos(((comp.sy / comp.n) * Math.PI) / 180);
      const areaKm2 = Math.round(comp.n * (g.step * KM) ** 2 * cos);
      const lon = lonOf(comp.minAt), lat = latOf(comp.minAt);
      const rates = bins.get(c)?.map((v) => v / BIN_MIN) ?? null;
      const jump = rates ? lightningJump(rates, scan) : null;
      const recentJump = jump && scan - jump.at <= 10 * MIN ? jump : null;
      const o = ots.get(c) ?? [];
      const uv = o.find((t) => t.uv);
      // Seguimiento: la anterior con el mismo id.
      let cool: SatStorm['cool'] = null, motion: SatStorm['motion'] = null;
      if (prev && prev.lab.length) {
        const pi = prev.track.indexOf(L.track[c]);
        if (pi >= 0) {
          const pc = prev.comps[pi];
          const mins = (fr.time - prev.time) / MIN;
          cool = { dC: Math.round((comp.minK - pc.minK) * 10) / 10, minutes: Math.round(mins) };
          if (cool && (otherNowCount(pc, L, c) || otherPrevCount(comp, prev, pi))) cool = { ...cool, merged: true };
        }
      }
      // Movimiento: el corrimiento que mejor calza el dibujo de la nube con la imagen anterior (correlación espacial,
      // el otro método de seguimiento que describe ForTraCC). Funciona aunque la nube se una o se parta.
      const pf = fi > 0 ? this.sat.irFrame(frames[fi - 1].id) : null;
      if (pf && fr.time - pf.time <= 21 * MIN) motion = shiftMotion(comp, fr.ir, pf.ir, (fr.time - pf.time) / MIN, cos);
      let cape: SatStorm['cape'] = null;
      if (live) {
        // CAPE: el satélite lo mide solo con cielo despejado; se busca alrededor de la nube, cada vez más lejos.
        const cx = comp.sx / comp.n, cy = comp.sy / comp.n;
        const r0 = Math.sqrt(areaKm2 / Math.PI);
        outer: for (let r = r0 + 10; r <= r0 + 160; r += 25) {
          let best: { cape: number; li: number } | null = null;
          for (let a = 0; a < 360; a += 30) {
            const v = this.deps.dsi(cx + (r * Math.sin((a * Math.PI) / 180)) / (KM * cos), cy + (r * Math.cos((a * Math.PI) / 180)) / KM);
            if (v && (!best || v.cape > best.cape)) best = v;
          }
          if (best) {
            cape = { cape: best.cape, li: best.li, km: Math.round(r - r0) };
            break outer;
          }
        }
      }
      const signals: SatStorm['signals'] = [];
      if (o.length) signals.push('ot');
      if (uv) signals.push('uv');
      if (recentJump) signals.push('salto');
      const place = placeAt(lon, lat);
      const st: SatStorm = {
        id: L.track[c],
        lon: round3(lon),
        lat: round3(lat),
        cx: round3(comp.sx / comp.n),
        cy: round3(comp.sy / comp.n),
        areaKm2,
        minC: Math.round(comp.minK - 273.15),
        flashes10: n,
        perMin: Math.round((n / 10) * 10) / 10,
        rates: rates?.map((r) => Math.round(r * 10) / 10) ?? null,
        jump: recentJump ? { at: new Date(recentJump.at).toISOString(), rate: Math.round(recentJump.rate * 10) / 10 } : null,
        jumpOk: !!rates,
        ot: o.length ? { n: o.length, minC: Math.round(Math.min(...o.map((t) => t.btK)) - 273.15), maxDiffK: Math.round(Math.max(...o.map((t) => t.anvilK - t.btK)) * 10) / 10 } : null,
        uv: uv?.uv ? { diffK: Math.round(uv.uv.diffK), km: Math.round(uv.uv.km) } : null,
        mega: megas.has(c) ? { n: megas.get(c)!.length, maxKm: Math.round(Math.max(...megas.get(c)!)) } : null,
        cool,
        motion,
        ageMin: Math.round((fr.time - L.since[c]) / MIN),
        cape,
        place: place ? `${place.nombre}, ${place.provincia}` : null,
        hull: hull(comp.cells),
        signals,
        big: areaKm2 >= MCC_KM2,
        topes: o.slice().sort((a, b) => b.anvilK - b.btK - (a.anvilK - a.btK)).slice(0, 10).map((t) => [round3(t.lon), round3(t.lat), Math.round(t.anvilK - t.btK)]),
      };
      st.zonas = zonasDe(fr.ir, L.lab, c, o.length ? o.map((t) => Math.floor((g.n - t.lat) / g.step) * g.W + Math.floor((t.lon - g.w) / g.step)).filter((k) => L.lab[k] === c) : [comp.minAt]);
      st.pel = this.deps.peligros?.(st, comp.minK, scan) ?? null;
      const fl = suyos.get(c) ?? [], celdas = celdasRayos(fl, scan);
      const partes = partesDe(st, {
        celdas, topes: o, rayos: fl, completos: !!flashes, scan, ir: fr.ir, lab: L.lab, c, lugar: lugarDeNucleo,
        topesAntes: frames.slice(Math.max(0, fi - 3), Math.max(0, fi)).reverse().map((f) => ({ min: (fr.time - Date.parse(f.time)) / MIN, tops: this.deps.tops(f.id).tops })).filter((x) => x.min <= 31),
        previa: pf && fr.time - pf.time <= 21 * MIN ? { ir: pf.ir, min: (fr.time - pf.time) / MIN } : null,
      });
      for (const p of partes) p.pel = this.deps.peligros?.({ ...p, hull: st.hull }, p.minC + 273.15, scan, p.r) ?? null;
      if (partes.length) st.partes = partes;
      st.tipo = this.tipo(st, fl, celdas, scan);
      storms.push(st);
    }
    storms.sort((a, b) => b.signals.length - a.signals.length || b.flashes10 - a.flashes10);
    const body = { ...base, storms: storms.slice(0, MAX_STORMS) };
    this.cache.set(key, body);
    while (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value!);
    return body;
  }

  private tipo(s: SatStorm, fl: Flash[], cs: ReturnType<typeof celdasRayos>, scan: number): SatStorm['tipo'] {
    const amb = this.deps.ambiente?.(s.lon, s.lat) ?? { shear: null, alto: null };
    const sup = (x: SatStorm) => x.pel?.supercelda.c ?? 0, top = [...(s.partes ?? [])].sort((a, b) => sup(b) - sup(a) || b.perMin - a.perMin)[0];
    const m = top ? top.motion : (cs[0]?.motion ?? s.motion);
    const g = m && m.kmh >= 10 && amb.alto ? { u: (m.kmh / 3.6) * Math.sin((m.heading * Math.PI) / 180), v: (m.kmh / 3.6) * Math.cos((m.heading * Math.PI) / 180) } : null;
    return tipoDe(s, { zona: medir(fl.filter((x) => x.t >= scan - 10 * MIN)), celdas: cs.length, sup: (top?.pel ?? s.pel)?.supercelda.c ?? 0 },
      { shear: amb.shear, arriba: g ? Math.hypot(amb.alto!.u - g.u, amb.alto!.v - g.v) : null });
  }
}

/** Un núcleo se nombra por la ciudad que tiene al lado: «La Capital» no dice que es Santa Fe. */
function lugarDeNucleo(lon: number, lat: number): string | null {
  const km = (l: { lon: number; lat: number }) => Math.hypot((l.lon - lon) * KM * Math.cos((lat * Math.PI) / 180), (l.lat - lat) * KM);
  // Primero una ciudad grande a 15 km o menos, después una cabecera de departamento, y si no el pueblo más cercano.
  const orden = (l: { nombre: string; cabecera: boolean; lon: number; lat: number }) => (esGrande(l.nombre) && km(l) <= 15 ? 0 : l.cabecera && km(l) <= 15 ? 100 : 200) + km(l);
  const l = cercaDe(lon, lat, 30).sort((a, b) => orden(a) - orden(b))[0];
  if (l) return l.nombre === 'Ciudad Autónoma de Buenos Aires' ? l.nombre : `${l.nombre}, ${l.provincia}`;
  const p = placeAt(lon, lat);
  return p && `${p.nombre}, ${p.provincia}`;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Hasta cuántas celdas se corre (8 × 2,5 km = 20 km: ~120 km/h entre imágenes de 10 min). */
const MAX_SHIFT = 8;

function otherNowCount(pc: Comp, L: Labeled, c: number): number {
  const s = new Set<number>();
  for (const k of pc.cells) {
    const q = L.lab[k];
    if (q >= 0 && q !== c && L.comps[q].n >= MIN_CELLS) s.add(q);
  }
  return s.size;
}
function otherPrevCount(comp: Comp, prev: Labeled, pi: number): number {
  const s = new Set<number>();
  for (const k of comp.cells) {
    const q = prev.lab[k];
    if (q >= 0 && q !== pi && prev.comps[q].n >= MIN_CELLS) s.add(q);
  }
  return s.size;
}

/**
 * Corrimiento (en celdas) que minimiza la diferencia de temperatura entre la nube de ahora y la imagen anterior.
 * Se usan como mucho 2500 celdas de la nube (repartidas). Si el mejor está en el borde de lo probado, o no mejora
 * claramente a quedarse quieto, no se da movimiento.
 */
export function shiftMotion(comp: Comp, now: Uint8Array, prev: Uint8Array, minutes: number, cos: number): { kmh: number; heading: number } | null {
  const stride = Math.max(1, Math.floor(comp.n / 2500));
  const ks: number[] = [];
  for (let q = 0; q < comp.n; q += stride) ks.push(comp.cells[q]);
  let best = Infinity, bx = 0, by = 0, still = Infinity;
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++)
    for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) {
      let sum = 0, n = 0;
      for (const k of ks) {
        const i = (k % g.W) - dx, j = Math.floor(k / g.W) - dy;
        if (i < 0 || j < 0 || i >= g.W || j >= g.H) continue;
        const a = now[k], b = prev[j * g.W + i];
        if (!a || !b) continue;
        sum += Math.abs(a - b);
        n++;
      }
      if (n < ks.length / 2) continue;
      const m = sum / n;
      if (!dx && !dy) still = m;
      if (m < best) (best = m), (bx = dx), (by = dy);
    }
  if (!Number.isFinite(best) || Math.abs(bx) === MAX_SHIFT || Math.abs(by) === MAX_SHIFT) return null;
  if (!bx && !by) return { kmh: 0, heading: 0 };
  if (!(best < still)) return null;
  // dx: celdas al este; dy: celdas al sur (las filas crecen hacia el sur).
  const kmE = bx * g.step * KM * cos, kmN = -by * g.step * KM;
  return { kmh: Math.round((Math.hypot(kmE, kmN) / minutes) * 60), heading: Math.round(((Math.atan2(kmE, kmN) * 180) / Math.PI + 360) % 360) };
}

/** Contorno simplificado de la nube (envolvente convexa de sus celdas), para dibujarla al elegirla. */
function hull(cells: Int32Array): [number, number][] {
  // Por fila, la primera y la última celda: alcanza para la envolvente y son muchos menos puntos.
  const rows = new Map<number, [number, number]>();
  for (const k of cells) {
    const j = Math.floor(k / g.W), i = k % g.W;
    const r = rows.get(j);
    if (!r) rows.set(j, [i, i]);
    else (r[0] = Math.min(r[0], i)), (r[1] = Math.max(r[1], i));
  }
  const P: [number, number][] = [];
  for (const [j, [a, b]] of rows) {
    P.push([g.w + a * g.step, g.n - (j + 0.5) * g.step]);
    P.push([g.w + (b + 1) * g.step, g.n - (j + 0.5) * g.step]);
  }
  const h = envolvente(P);
  // Como mucho 40 puntos.
  const step = Math.max(1, Math.ceil(h.length / 40));
  return h.filter((_, i) => i % step === 0).map(([x, y]) => [round3(x), round3(y)]);
}
