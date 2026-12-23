/**
 * Seguimiento de tormentas por satélite (el dibujo está en trayectorias-layer.ts): convierte cada tormenta del
 * GOES-19 (server/providers/goes/tormentas.ts) en una trayectoria. El rumbo lo calcula el servidor con los rayos, el
 * viento y las tormentas vecinas (server/rumbo.ts); acá solo se proyecta. Funciones puras, sin mapa.
 */
import { numero } from '../../shared/formato.ts';
import { colorPeligro, etiqueta, type PeligroId } from '../../shared/peligros.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { Trayecto } from './trayectorias-layer.ts';
import { conePolygon, frontBars, headingShort, uncertainty } from './trayectorias.ts';

const KM = 111.32;
const STEP_MIN = 15;
/** Más lento que esto no se dibuja la flecha: con menos no se distingue para dónde va. */
export const SAT_MIN_KMH = 10;
/** Más rápido es casi seguro una mala coincidencia. */
const MAX_KMH = 120;
/** El tope más frío puede saltar de lugar en una nube grande: un punto anterior vale si cae a menos de esto de lo medido. */
const PAST_TOL_KM = 20;
/** Tamaño del núcleo para la punta de la zona (km): el satélite ve la nube, mucho más grande que la lluvia. */
const CORE_KM = 8;
const MAX_HALF_KM = 25;

const n1 = (x: number) => numero(x, x < 10 ? 1 : 0);

/** `past`: las imágenes anteriores, de la más nueva a la más vieja, con los minutos que pasaron hasta la actual. */
export function satTracks(storms: SatStorm[], past: { min: number; storms: SatStorm[] }[], horizon: number, que: PeligroId | null = null): Trayecto[] {
  const out: Trayecto[] = [];
  for (const s of storms) {
    const mv = s.motion;
    if (!mv || mv.kmh > MAX_KMH) continue;
    const cos = Math.cos((s.lat * Math.PI) / 180);
    // Plano local en km, con y hacia abajo.
    const toLL = ([x, y]: [number, number]): [number, number] => [s.lon + x / (KM * cos), s.lat - y / KM];
    const a = (mv.heading * Math.PI) / 180;
    const vx = (mv.kmh / 60) * Math.sin(a), vy = (-mv.kmh / 60) * Math.cos(a);
    const moves = mv.kmh >= SAT_MIN_KMH;
    const seen: [number, number][] = [];
    if (moves)
      for (const p of past) {
        // Los núcleos de una nube no guardan el número entre imágenes: es el de la misma nube más cerca de donde tendría que estar.
        const lejos = (o: SatStorm) => Math.hypot((o.lon - s.lon) * KM * cos + vx * p.min, -(o.lat - s.lat) * KM + vy * p.min);
        const q = s.de ? p.storms.filter((x) => x.de === s.de).sort((a, b) => lejos(a) - lejos(b))[0] : p.storms.find((x) => x.id === s.id);
        if (!q) break;
        const x = (q.lon - s.lon) * KM * cos, y = -(q.lat - s.lat) * KM;
        if (Math.hypot(x + vx * p.min, y + vy * p.min) > PAST_TOL_KM) break;
        seen.unshift([q.lon, q.lat]);
      }
    const near = storms.filter((o) => o !== s && o.motion && o.motion.kmh >= SAT_MIN_KMH && Math.hypot((o.lon - s.lon) * KM * cos, (o.lat - s.lat) * KM) <= 150);
    const spread = uncertainty({ heading: mv.heading, kmh: mv.kmh, neighborHeadings: near.map((o) => o.motion!.heading) });
    const steps: number[] = [];
    for (let m = STEP_MIN; m <= horizon; m += STEP_MIN) steps.push(m);
    const halfW = Math.min(MAX_HALF_KM, Math.max(CORE_KM, s.r ?? Math.sqrt(s.areaKm2 / Math.PI)));
    const ring = (m: number) => conePolygon(0, 0, vx, vy, m, spread, CORE_KM).map(toLL);
    const jump = s.signals.includes('salto'), pel = que && etiqueta(s.pel, que);
    out.push({
      id: s.id,
      lon: s.lon,
      lat: s.lat,
      kmh: mv.kmh,
      heading: mv.heading,
      past: seen,
      path: moves ? steps.map((m) => toLL([vx * m, vy * m])) : [],
      spread,
      bars: moves ? frontBars(0, 0, vx, vy, halfW, spread.deg, steps).map((b) => ({ m: b.m, a: toLL(b.a), b: toLL(b.b) })) : [],
      cone: moves ? ring(horizon) : [],
      coneNear: moves ? ring(horizon / 2) : [],
      color: (que && colorPeligro(s.pel, que)) || '',
      label: moves ? `${headingShort(mv.heading)} ${Math.round(mv.kmh)} km/h` : 'casi quieta',
      // Con un parámetro de «Severo», la línea dice eso; si no hay nada que decir de esta tormenta, no se escribe.
      badge: que ? pel || '' : jump ? `SALTO DE RAYOS · ${n1(s.perMin)}/min` : `${n1(s.perMin)} rayos/min`,
      peso: s.perMin,
    });
  }
  return out;
}
