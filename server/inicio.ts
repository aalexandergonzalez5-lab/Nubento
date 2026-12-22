/**
 * Resumen de un lugar para la pantalla de inicio: la estación oficial que mejor lo representa, las tormentas y los
 * rayos que tiene alrededor. Funciones sin red (los datos ya los tiene el servidor): se prueban solas.
 */
import { VIEJA_MS, type EstacionMeteo } from '../shared/estaciones.ts';
import { ALREDEDOR_KM, type EstacionCerca, type TormentaCerca } from '../shared/inicio.ts';
import type { SatStorm } from '../shared/tormentas-sat.ts';
import { amenazaDe, bearing, distKm, distToHull, stormsFor } from './push/reglas.ts';

/** Más lejos que esto, una estación ya no dice cómo está tu zona (criterio de Nubento). */
const ESTACION_KM = 120;
/** A una estación a la que le falta el viento o la humedad se la cuenta como si estuviera más lejos (km por dato). */
const FALTA_KM = 12;

const cerca = (e: EstacionMeteo, lon: number, lat: number): EstacionCerca => ({ ...e, km: Math.round(distKm(lon, lat, e.lon, e.lat) * 10) / 10, hacia: Math.round(bearing(lon, lat, e.lon, e.lat)) });

/** La estación principal (con temperatura, de hace 2 h o menos) y hasta `n` más, una por cada dirección y anillo. */
export function estacionesDe(es: EstacionMeteo[], lon: number, lat: number, now: number, n = 9): { estacion: EstacionCerca | null; vecinas: EstacionCerca[] } {
  const utiles = es
    .filter((e) => e.temp !== null && now - Date.parse(e.t) <= VIEJA_MS && Math.abs(e.lat - lat) < 2)
    .map((e) => cerca(e, lon, lat))
    .filter((e) => e.km <= ALREDEDOR_KM)
    .sort((a, b) => a.km - b.km);
  const costo = (e: EstacionCerca) => e.km + (e.viento === null ? FALTA_KM : 0) + (e.hum === null ? FALTA_KM : 0);
  const estacion = utiles.filter((e) => e.km <= ESTACION_KM).sort((a, b) => costo(a) - costo(b))[0] ?? null;
  const usados = new Set<string>();
  const vecinas: EstacionCerca[] = [];
  for (const e of utiles) {
    if (e.id === estacion?.id || e.km < 22) continue;
    const k = `${Math.floor(((e.hacia + 22.5) % 360) / 45)}|${e.km > 85 ? 2 : 1}`;
    if (usados.has(k)) continue;
    usados.add(k);
    vecinas.push(e);
    if (vecinas.length >= n) break;
  }
  return { estacion, vecinas };
}

/** Tormentas por satélite a ALREDEDOR_KM o menos, de la más cercana a la más lejana. */
export function tormentasDe(storms: SatStorm[], lon: number, lat: number, lluviaEn?: (s: SatStorm) => number | null): TormentaCerca[] {
  const vienen = new Map(stormsFor(storms, lon, lat, 'todas').map((h) => [h.s.id, h]));
  const out: TormentaCerca[] = [];
  for (const s of storms) {
    const hit = vienen.get(s.id);
    // Sin rayos no es una tormenta: puede ser solo una nube alta y fría.
    if (!s.flashes10) continue;
    const km = hit?.km ?? distToHull(lon, lat, s.hull, s.cx, s.cy);
    if (km > ALREDEDOR_KM) continue;
    const a = hit ? amenazaDe(hit, lluviaEn?.(s) ?? null) : null;
    out.push({
      id: s.id, km: Math.round(km), hacia: Math.round(bearing(lon, lat, s.lon, s.lat)), lon: s.lon, lat: s.lat, hull: s.hull,
      mov: s.motion, eta: hit?.eta ?? null, fuerte: a?.fuerte ?? s.signals.length >= 2, grande: s.big, rayosMin: s.perMin, topeC: s.minC, riesgos: a?.riesgos ?? null,
    });
  }
  return out.sort((a, b) => a.km - b.km).slice(0, 12);
}

/** Rayos alrededor, raleados a uno (el más nuevo) por cuadrito de ~5 km. */
export function rayosDe(flashes: { lon: number; lat: number; t: number }[], lon: number, lat: number, hasta: number, tope = 500): { puntos: [number, number, number][]; n: number } {
  const cos = Math.cos((lat * Math.PI) / 180);
  const m = new Map<string, [number, number, number]>();
  let n = 0;
  for (const f of flashes) {
    if (Math.hypot((f.lon - lon) * 111.32 * cos, (f.lat - lat) * 111.32) > ALREDEDOR_KM) continue;
    n++;
    const k = `${Math.round(f.lon * 20)},${Math.round(f.lat * 20)}`;
    const min = Math.max(0, Math.round((hasta - f.t) / 60_000));
    const v = m.get(k);
    if (!v || min < v[2]) m.set(k, [Math.round(f.lon * 100) / 100, Math.round(f.lat * 100) / 100, min]);
  }
  return { puntos: [...m.values()].sort((a, b) => a[2] - b[2]).slice(0, tope), n };
}
