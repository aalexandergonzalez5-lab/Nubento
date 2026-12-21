/**
 * Seguimiento de tormentas por satélite con el mismo dibujo que el del radar (nowcast-layer.ts): convierte cada tormenta
 * del GOES-19 (server/providers/goes/tormentas.ts) en una trayectoria. El movimiento lo mide el servidor comparando la
 * nube con la imagen anterior; acá solo se proyecta. Funciones puras, sin mapa.
 */
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { NowcastTrack } from './nowcast-layer.ts';
import { conePolygon, frontBars, headingShort, uncertainty } from './nowcast.ts';

const KM = 111.32;
const STEP_MIN = 15;
/** Más lento que esto no se dibuja: el píxel del satélite (~2–3 km cada 10 min) no distingue menos. */
export const SAT_MIN_KMH = 10;
/** Más rápido es casi seguro una mala coincidencia (igual que en el radar). */
const MAX_KMH = 120;
/** El tope más frío puede saltar de lugar en una nube grande: un punto anterior vale si cae a menos de esto de lo medido. */
const PAST_TOL_KM = 20;
/** Tamaño del núcleo para la punta de la zona (km): el satélite ve la nube, mucho más grande que la lluvia. */
const CORE_KM = 8;
const MAX_HALF_KM = 25;

const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: x < 10 ? 1 : 0 });

/** `past`: las imágenes anteriores, de la más nueva a la más vieja, con los minutos que pasaron hasta la actual. */
export function satTracks(storms: SatStorm[], past: { min: number; storms: SatStorm[] }[], time: number, horizon: number, covered: (lon: number, lat: number) => boolean): NowcastTrack[] {
  const out: NowcastTrack[] = [];
  for (const s of storms) {
    const mv = s.motion;
    if (!mv || mv.kmh > MAX_KMH || covered(s.lon, s.lat)) continue;
    const cos = Math.cos((s.lat * Math.PI) / 180);
    // Plano local en km, con y hacia abajo (como la grilla del radar).
    const toLL = ([x, y]: [number, number]): [number, number] => [s.lon + x / (KM * cos), s.lat - y / KM];
    const a = (mv.heading * Math.PI) / 180;
    const vx = (mv.kmh / 60) * Math.sin(a), vy = (-mv.kmh / 60) * Math.cos(a);
    const moves = mv.kmh >= SAT_MIN_KMH;
    const seen: [number, number][] = [];
    if (moves)
      for (const p of past) {
        const q = p.storms.find((x) => x.id === s.id);
        if (!q) break;
        const x = (q.lon - s.lon) * KM * cos, y = -(q.lat - s.lat) * KM;
        if (Math.hypot(x + vx * p.min, y + vy * p.min) > PAST_TOL_KM) break;
        seen.unshift([q.lon, q.lat]);
      }
    const near = storms.filter((o) => o !== s && o.motion && o.motion.kmh >= SAT_MIN_KMH && Math.hypot((o.lon - s.lon) * KM * cos, (o.lat - s.lat) * KM) <= 150);
    const spread = uncertainty({ source: 'match', heading: mv.heading, kmh: mv.kmh, neighborHeadings: near.map((o) => o.motion!.heading) });
    const steps: number[] = [];
    for (let m = STEP_MIN; m <= horizon; m += STEP_MIN) steps.push(m);
    const halfW = Math.min(MAX_HALF_KM, Math.max(CORE_KM, Math.sqrt(s.areaKm2 / Math.PI)));
    const ring = (m: number) => conePolygon(0, 0, vx, vy, m, spread, CORE_KM).map(toLL);
    const d = halfW / KM;
    const jump = s.signals.includes('salto');
    out.push({
      lon: s.lon,
      lat: s.lat,
      kmh: mv.kmh,
      heading: mv.heading,
      max: NaN,
      source: 'match',
      prevTime: time - (past[0]?.min ?? 10) * 60_000,
      past: seen,
      box: [s.lon - d / cos, s.lat - d, s.lon + d / cos, s.lat + d],
      path: moves ? steps.map((m) => toLL([vx * m, vy * m])) : [],
      spread,
      bars: moves ? frontBars(0, 0, vx, vy, halfW, spread.deg, steps).map((b) => ({ m: b.m, a: toLL(b.a), b: toLL(b.b) })) : [],
      cone: moves ? ring(horizon) : [],
      coneNear: moves ? ring(horizon / 2) : [],
      trend: null,
      prevMax: null,
      sat: {
        id: s.id,
        label: `Tope ${Math.round(s.minC)} °C · ${moves ? `${headingShort(mv.heading)} ${Math.round(mv.kmh)} km/h` : 'casi quieta'}`,
        badge: jump ? `SALTO DE RAYOS · ${n1(s.perMin)}/min` : `${n1(s.perMin)} rayos/min`,
      },
    });
  }
  return out;
}
