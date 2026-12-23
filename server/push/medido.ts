/**
 * Avisos por lo que MIDE una estación oficial cerca de la persona: una ráfaga muy fuerte o mucha lluvia acumulada.
 * No se usa el radar: solo el dato de la estación, que siempre es de un organismo oficial.
 *
 * Umbrales:
 * - Ráfaga: 74 km/h (46 mph, aviso por viento del Servicio Meteorológico de EE. UU.) y 93 km/h (58 mph, tormenta severa
 *   para el mismo servicio). La primera solo si hay tormenta en esa zona: en la Patagonia es un día común.
 * - Lluvia en 1 hora: 30 y 60 mm, los cortes más altos del Plan Meteoalerta de AEMET (España; cambian según la zona).
 * - Lluvia en 24 h (100 y 150 mm), distancias, demoras y repeticiones: criterio de Nubento.
 */
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import type { PushPayload } from '../../shared/avisos-push.ts';
import { MEDIDA_KMH } from '../../shared/peligros.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { bearing, distKm, distToHull, rumbo } from './reglas.ts';

const MIN = 60_000;
export const RAFAGA_KM = 25;
export const LLUVIA_KM = 15;
export const RAFAGA_KMH = MEDIDA_KMH;
export const LLUVIA_1H = [30, 60] as const;
export const LLUVIA_24H = [100, 150] as const;
/** La ráfaga ya pasó hace rato: no sirve. La lluvia sí: la red hidrológica llega con 1 a 2 h de demora. */
const RAFAGA_EDAD = 45 * MIN;
const LLUVIA_EDAD = 150 * MIN;
const REPITE = { rafaga: 6 * 60 * MIN, h1: 6 * 60 * MIN, h24: 24 * 60 * MIN } as const;

type Tipo = keyof typeof REPITE;
export type MemoriaMedido = Partial<Record<Tipo, { n: number; t: number }>>;

export interface EntradaMedido {
  now: number;
  lon: number;
  lat: number;
  estaciones?: EstacionMeteo[];
  storms: SatStorm[] | null;
  url: string;
}

const nivel = (v: number | null | undefined, u: readonly [number, number]) => (v == null ? 0 : v >= u[1] ? 2 : v >= u[0] ? 1 : 0);
const hora = (t: string) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires', hour12: false });

/** Tormenta en la estación: la informa el aeropuerto, o el satélite ve una nube con rayos a 30 km o menos. */
function tormentaEn(e: EstacionMeteo, storms: SatStorm[] | null): { s: SatStorm | null } | null {
  let best: { s: SatStorm; km: number } | null = null;
  for (const s of storms ?? []) {
    const km = distToHull(e.lon, e.lat, s.hull, s.cx, s.cy);
    if (km <= 30 && (!best || km < best.km)) best = { s, km };
  }
  return best || /tormenta|turbonada|granizo/i.test(e.cielo ?? '') ? { s: best?.s ?? null } : null;
}

/** ¿Esa tormenta ya pasó por acá? Va en sentido contrario a la persona. Cerca (10 km) vale siempre. */
function seAleja(e: EstacionMeteo, s: SatStorm | null, km: number, x: EntradaMedido): boolean {
  if (km <= 10 || !s?.motion || s.motion.kmh < 10) return false;
  return Math.abs(((bearing(e.lon, e.lat, x.lon, x.lat) - s.motion.heading + 540) % 360) - 180) > 90;
}

/** Lo nuevo para avisar (como mucho uno por vuelta, lo más grave); actualiza la memoria. */
export function medidoNuevo(m: MemoriaMedido, x: EntradaMedido): PushPayload | null {
  for (const k of Object.keys(m) as Tipo[]) if (x.now - m[k]!.t > REPITE[k]) delete m[k];
  type C = { tipo: Tipo; n: number; v: number; e: EstacionMeteo; km: number; tormenta: boolean };
  const cs: C[] = [];
  for (const e of x.estaciones ?? []) {
    if (Math.abs(e.lat - x.lat) > 0.3) continue;
    const km = distKm(x.lon, x.lat, e.lon, e.lat);
    const edad = x.now - Date.parse(e.t);
    const r = nivel(e.rafaga, RAFAGA_KMH);
    if (r && km <= RAFAGA_KM && edad <= RAFAGA_EDAD) {
      const t = tormentaEn(e, x.storms);
      if ((t || r === 2) && !seAleja(e, t?.s ?? null, km, x)) cs.push({ tipo: 'rafaga', n: r, v: e.rafaga!, e, km, tormenta: !!t });
    }
    // Lluvia fuerte con el aire seco en la misma estación: el pluviómetro anda mal.
    if (km > LLUVIA_KM || edad > LLUVIA_EDAD || (e.hum !== null && e.hum < 60)) continue;
    const h1 = e.lluvia?.que === 'hora' ? nivel(e.lluvia.mm, LLUVIA_1H) : 0;
    if (h1) cs.push({ tipo: 'h1', n: h1, v: e.lluvia!.mm, e, km, tormenta: false });
    // El total del día solo interesa si sigue lloviendo.
    const h24 = e.lluvia && e.lluvia.mm > 0 ? nivel(e.lluvia24, LLUVIA_24H) : 0;
    if (h24) cs.push({ tipo: 'h24', n: h24, v: e.lluvia24!, e, km, tormenta: false });
  }
  const c = cs.filter((y) => (m[y.tipo]?.n ?? 0) < y.n).sort((a, b) => b.n - a.n || Number(b.tipo === 'rafaga') - Number(a.tipo === 'rafaga') || b.v - a.v || a.km - b.km)[0];
  if (!c) return null;
  m[c.tipo] = { n: c.n, t: x.now };
  const a = c.km < 1.5 ? 'al lado tuyo' : `a ${Math.round(c.km)} km de vos`;
  // Sin valores: están en la web, al tocar.
  const donde = `la estación ${c.e.nombre}${c.km < 1.5 ? '' : `, al ${rumbo(bearing(x.lon, x.lat, c.e.lon, c.e.lat))}`}, a las ${hora(c.e.t)}`;
  const base = { url: x.url, important: c.n === 2 };
  if (c.tipo === 'rafaga')
    return { ...base, tag: 'medido-viento', title: `💨 Ráfagas ${c.n === 2 ? 'muy fuertes' : 'fuertes'} ${a}`, body: `Las midió ${donde}${c.tormenta ? ', con tormenta' : ''}.` };
  return { ...base, tag: 'medido-lluvia', title: `🌧️ ${c.n === 2 ? 'Muchísima' : 'Mucha'} lluvia en ${c.tipo === 'h1' ? 'una hora' : 'el día'} ${a}`, body: `La midió ${donde}. No cruces calles inundadas.` };
}
