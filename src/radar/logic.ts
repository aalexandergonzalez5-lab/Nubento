/** Lógica pura del radar (sin DOM ni mapa): testeable en Node. */
import type { RadarFrame, RadarSite } from '../../shared/radar.ts';

export type Bounds = [number, number, number, number]; // oeste, sur, este, norte

const intersects = (a: Bounds, b: Bounds) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * Radares cuya cobertura toca la vista, del más cercano al centro al más lejano.
 * Se limita la cantidad para no cargar de más en celulares (vista de todo el país).
 */
export function radarsInView(radars: RadarSite[], view: Bounds, max: number): string[] {
  const cx = (view[0] + view[2]) / 2;
  const cy = (view[1] + view[3]) / 2;
  return radars
    .filter((r) => intersects(r.extent, view))
    .map((r) => ({ code: r.code, d: (r.lon - cx) ** 2 + (r.lat - cy) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map((r) => r.code);
}

export interface Slot {
  /** Hora del cuadro (ms). */
  time: number;
  /** Un barrido por radar (el más reciente que no sea posterior a `time` ni demasiado viejo). */
  frames: RadarFrame[];
}

export interface SlotOptions {
  /** Minutos hacia atrás de la animación (0 = solo el último cuadro). */
  minutes: number;
  /** Separación entre cuadros. Los RMA escanean ~cada 10 min. */
  stepMin?: number;
  /** Un barrido más viejo que esto respecto del cuadro no se muestra (mejor nada que un dato viejo). */
  toleranceMin?: number;
}

/**
 * Arma los cuadros de la animación. Cada radar escanea a su propio horario, así que cada cuadro
 * junta, por radar, el último barrido disponible hasta esa hora. Ordenados del más viejo al más nuevo.
 */
export function buildSlots(frames: RadarFrame[], o: SlotOptions): Slot[] {
  if (!frames.length) return [];
  const step = (o.stepMin ?? 10) * 60_000;
  const tol = (o.toleranceMin ?? 15) * 60_000;
  const byRadar = new Map<string, RadarFrame[]>();
  for (const f of frames) {
    const l = byRadar.get(f.radar) ?? [];
    l.push(f);
    byRadar.set(f.radar, l);
  }
  for (const l of byRadar.values()) l.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const latest = Math.max(...frames.map((f) => Date.parse(f.time)));
  const n = Math.floor(o.minutes * 60_000 / step);
  const slots: Slot[] = [];
  for (let k = n; k >= 0; k--) {
    const time = latest - k * step;
    const picked: RadarFrame[] = [];
    for (const list of byRadar.values()) {
      const ok = list.filter((f) => {
        const t = Date.parse(f.time);
        return t <= time && t >= time - tol;
      });
      if (!ok.length) continue;
      // Si hay varios volúmenes a la misma hora, se prefiere el 01 (el que pide primero el visor de WebMet).
      const newest = Date.parse(ok.at(-1)!.time);
      const sameTime = ok.filter((f) => newest - Date.parse(f.time) < 60_000);
      picked.push(sameTime.find((f) => f.vol === '01') ?? sameTime.at(-1)!);
    }
    slots.push({ time, frames: picked });
  }
  return slots;
}

/**
 * Qué cuadros dejar cargados en el mapa sin pasar de `maxLayers` capas (radares × cuadros), para que la barra de
 * tiempo llegue lejos sin llenar la memoria del celular. `ahead` (reproduciendo): el actual y los que siguen, dando la
 * vuelta al principio; si no (arrastrando), los de alrededor del actual.
 */
export function slotWindow(slots: Slot[], index: number, maxLayers: number, ahead: boolean): Slot[] {
  const n = slots.length;
  const radars = Math.max(1, ...slots.map((s) => s.frames.length));
  const size = Math.max(1, Math.floor(maxLayers / radars));
  if (size >= n) return slots;
  const i = Math.min(n - 1, Math.max(0, index));
  if (ahead) return Array.from({ length: size }, (_, k) => slots[(i + k) % n]);
  const start = Math.min(n - size, Math.max(0, i - Math.floor(size / 2)));
  return slots.slice(start, start + size);
}

/** El cuadro más cercano a una hora, a no más de `tol` ms. Los cuadros sin ningún barrido (hueco de datos) no cuentan. */
export function nearestSlot(slots: Slot[], t: number, tol: number): Slot | null {
  let best: Slot | null = null;
  for (const s of slots) if (s.frames.length && Math.abs(s.time - t) <= tol && (!best || Math.abs(s.time - t) < Math.abs(best.time - t))) best = s;
  return best;
}

/** Qué significa un valor de reflectividad, en palabras. Orientativo: no es una medición de lluvia. */
export function dbzWords(dbz: number): string {
  if (dbz < 20) return 'llovizna o lluvia muy débil';
  if (dbz < 35) return 'lluvia débil a moderada';
  if (dbz < 45) return 'lluvia moderada a fuerte';
  // «Tormenta» lo dicen los rayos (ver mezcla.ts), no los dBZ solos.
  if (dbz < 55) return 'lluvia intensa';
  return 'muy intensa, posible granizo';
}

/** "21:40" en hora argentina. */
export function hhmm(t: number): string {
  return new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' }).format(t);
}

/** Antigüedad en palabras: "recién", "hace 12 min", "hace 2 h". */
export function ago(t: number, now: number): string {
  const m = Math.round((now - t) / 60_000);
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  return `hace ${Math.round(m / 60)} h`;
}

/** Polígono aproximado de un círculo (para dibujar el alcance de cada radar). */
export function circle(lat: number, lon: number, km: number, n = 64): [number, number][] {
  const out: [number, number][] = [];
  const k = Math.cos((lat * Math.PI) / 180);
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    out.push([lon + (km * Math.sin(a)) / (111.32 * k), lat + (km * Math.cos(a)) / 111.32]);
  }
  return out;
}

/**
 * Deja solo las etiquetas que entran sin pisarse en una escala de ~208 px (medida en un celular; letra de 10 px ≈ 5,2 px
 * por carácter).
 * `pos` en % de la escala; `len` en caracteres. Se recorre de izquierda a derecha.
 */
export function spaced<T>(items: T[], pos: (t: T) => number, len: (t: T) => number, widthPx = 208): T[] {
  const out: T[] = [];
  let lastPos = -Infinity;
  let lastLen = 0;
  for (const it of items) {
    const gapPct = ((((len(it) + lastLen) / 2) * 5.2 + 3) / widthPx) * 100;
    if (pos(it) - lastPos < gapPct) continue;
    out.push(it);
    lastPos = pos(it);
    lastLen = len(it);
  }
  return out;
}

/** Caja [oeste, sur, este, norte] de `km` alrededor de un punto. */
export function around(lat: number, lon: number, km: number): Bounds {
  const dLat = km / 111.2;
  const dLon = km / (111.2 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/**
 * Traza (rotación): un solo cuadro con TODOS los barridos de los últimos `minutes` de cada radar; el mosaico se
 * queda con lo más fuerte de cada punto, así se ve el camino que dejó cada rotación.
 */
export function traceSlot(frames: RadarFrame[], minutes: number): Slot[] {
  const [last] = buildSlots(frames, { minutes: 0 });
  if (!last) return [];
  const from = last.time - minutes * 60_000;
  const radars = new Set(last.frames.map((f) => f.radar));
  const picked = frames.filter((f) => radars.has(f.radar) && Date.parse(f.time) > from && Date.parse(f.time) <= last.time);
  return [{ time: last.time, frames: picked }];
}
