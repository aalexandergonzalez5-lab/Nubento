/** Lógica pura del mapa de satélite y lluvia (sin DOM ni mapa): testeable en Node. */
import { horaMinuto } from '../../shared/formato.ts';
import { ralear } from '../../shared/historia.ts';
import type { RainFrame } from '../../shared/lluvia.ts';

export type Bounds = [number, number, number, number]; // oeste, sur, este, norte

/** Un momento de la barra de tiempo. `f`: la imagen de lluvia de esa hora (null: todavía no hay). */
export interface Cuadro {
  time: number;
  f: RainFrame | null;
}

/** Los cuadros de los últimos `minutes` minutos, del más viejo al más nuevo (0: solo el último). `nubes`: horas de las imágenes del satélite. */
export function cuadrosDe(frames: RainFrame[], minutes: number, nubes: number[] = []): Cuadro[] {
  const l: Cuadro[] = frames.map((f) => ({ time: Date.parse(f.time), f })), turno = (t: number) => Math.floor(t / 600_000), hay = new Set(l.map((c) => turno(c.time))), fin = Math.max(...l.map((c) => c.time));
  // Las horas con imagen de nubes y sin lluvia calculada van igual (la más nueva la marca la lluvia, que sale un ratito después).
  for (const t of nubes) if ((!l.length || t < fin || t > fin + 30 * 60_000) && !hay.has(turno(t))) l.push({ time: t, f: null });
  l.sort((a, b) => a.time - b.time);
  return ralear(l, (c) => c.time, minutes);
}

/**
 * Qué cuadros dejar cargados en el mapa sin pasar de `max`, para que la barra de tiempo llegue lejos sin llenar la
 * memoria del celular. `ahead` (reproduciendo): el actual y los que siguen, dando la vuelta al principio; si no
 * (arrastrando), los de alrededor del actual.
 */
export function ventana<T>(xs: T[], index: number, max: number, ahead: boolean): T[] {
  const n = xs.length, size = Math.max(1, max);
  if (size >= n) return xs;
  const i = Math.min(n - 1, Math.max(0, index));
  if (ahead) return Array.from({ length: size }, (_, k) => xs[(i + k) % n]);
  const start = Math.min(n - size, Math.max(0, i - Math.floor(size / 2)));
  return xs.slice(start, start + size);
}

/** Corre una figura del mapa (grados). */
export function correr(g: { coordinates: unknown }, x: number, y: number) {
  const mover = (c: unknown): unknown => (typeof (c as number[])[0] === 'number' ? [(c as number[])[0] + x, (c as number[])[1] + y] : (c as unknown[]).map(mover));
  g.coordinates = mover(g.coordinates);
}

/** Lo más cercano a una hora, a no más de `tol` ms. */
export function cercano<T extends { time: number }>(xs: T[], t: number, tol: number): T | null {
  let best: T | null = null;
  for (const s of xs) if (Math.abs(s.time - t) <= tol && (!best || Math.abs(s.time - t) < Math.abs(best.time - t))) best = s;
  return best;
}

/** "21:40" en hora argentina. */
export function hhmm(t: number): string {
  return horaMinuto(t);
}

const DIA = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
/** Como hhmm, pero si no es de hoy dice de qué día: "ayer 21:40". */
export function hhmmDia(t: number, now = Date.now()): string {
  const d = DIA.format(t);
  return d === DIA.format(now) ? hhmm(t) : `${d === DIA.format(now - 86_400_000) ? 'ayer' : d === DIA.format(now + 86_400_000) ? 'mañana' : d} ${hhmm(t)}`;
}

/** Antigüedad en palabras: "recién", "hace 12 min", "hace 2 h". */
export function ago(t: number, now: number): string {
  const m = Math.round((now - t) / 60_000);
  if (m <= -30) return `en ${Math.max(1, Math.round(-m / 60))} h`;
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  return `hace ${Math.round(m / 60)} h`;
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
