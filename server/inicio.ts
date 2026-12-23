/**
 * Resumen de un lugar para la pantalla de inicio: la estación oficial que mejor lo representa, las tormentas y los
 * rayos que tiene alrededor. Funciones sin red (los datos ya los tiene el servidor): se prueban solas.
 */
import { activaDe } from './nucleos.ts';
import { VIEJA_MS, type EstacionMeteo } from '../shared/estaciones.ts';
import { ALREDEDOR_KM, type EstacionCerca, type SondeoCerca, type TormentaCerca, type TormentaSevera } from '../shared/inicio.ts';
import type { SondeosResponse } from '../shared/sondeos.ts';
import { porNucleo, type SatStorm } from '../shared/tormentas-sat.ts';
import { claseDe, esAncha } from '../shared/peligros.ts';
import { vivoEn, type Nucleo } from './nucleos.ts';
import { amenazaDe, bearing, conSistemas, distKm, distToHull, stormsFor } from './push/reglas.ts';

/** Más lejos que esto, una estación ya no dice cómo está tu zona (criterio de Nubento). */
const ESTACION_KM = 120;
/** A una estación a la que le falta el viento o la humedad se la cuenta como si estuviera más lejos (km por dato). */
const FALTA_KM = 12;

const cerca = (e: EstacionMeteo, lon: number, lat: number): EstacionCerca => ({ ...e, km: Math.round(distKm(lon, lat, e.lon, e.lat) * 10) / 10, hacia: Math.round(bearing(lon, lat, e.lon, e.lat)) });

/** La estación principal (con temperatura, de hace 2 h o menos) y hasta `n` más, una por cada dirección y anillo. */
export function estacionesDe(es: EstacionMeteo[], lon: number, lat: number, now: number, n = 9): { estacion: EstacionCerca | null; vecinas: EstacionCerca[]; cercanas: EstacionCerca[] } {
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
  return { estacion, vecinas, cercanas: utiles.filter((e) => e.id !== estacion?.id).slice(0, 5) };
}

/** Tormentas por satélite a ALREDEDOR_KM o menos, de la más cercana a la más lejana. */
export function tormentasDe(storms: SatStorm[], lon: number, lat: number, lluviaEn?: (s: SatStorm) => number | null, ns?: Nucleo[]): TormentaCerca[] {
  const vienen = new Map((ns ? conSistemas(stormsFor(storms, lon, lat, 'todas'), storms, (s) => vivoEn(ns, lon, lat, s.id)) : stormsFor(storms, lon, lat, 'todas')).map((h) => [h.s.id, h]));
  const out: TormentaCerca[] = [];
  for (const s of storms) {
    const hit = vienen.get(s.id);
    // Sin rayos no es una tormenta: puede ser solo una nube alta y fría.
    if (!s.flashes10) continue;
    const borde = distToHull(lon, lat, s.hull, s.cx, s.cy), act = ns ? activaDe(ns, lon, lat, s.id) : null, km = act?.km ?? hit?.km ?? borde;
    if (Math.min(km, borde) > ALREDEDOR_KM) continue;
    // La distancia y la hora son las de la parte con rayos: el borde de la nube puede estar 100 km adelante.
    const v = ns ? vivoEn(ns, lon, lat, s.id) : undefined;
    const a = hit ? amenazaDe(hit, v === undefined || !esAncha(s) ? (lluviaEn?.(s) ?? null) : null, v) : null;
    out.push({
      id: s.id, km: Math.round(v ? v.km : km), hacia: Math.round(act?.hacia ?? bearing(lon, lat, s.lon, s.lat)), lon: s.lon, lat: s.lat, hull: s.hull,
      mov: s.motion, eta: a?.eta ?? null, ...(v ? { firme: v.firme, baja: v.baja } : {}), clase: a && (v || !s.big) ? a.clase : claseDe(s, s.pel), grande: s.big, rayosMin: v?.rayosMin ?? s.perMin, topeC: s.minC, riesgos: a?.riesgos ?? null,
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

/** `lugarDe` null: lejos de todo lo que cubre Nubento, no se muestra. Las tormentas de la región con probabilidad media o alta de granizo, ráfagas o supercelda; primero la peor. */
export function severasDe(storms: SatStorm[], lon: number, lat: number, lugarDe: (lon: number, lat: number) => string | null, tope = 6): { n: number; lista: TormentaSevera[] } {
  const xs = porNucleo(storms).flatMap((s) => {
    const p = s.pel, c = p ? Math.max(p.granizo.c, p.rafagas.c, p.supercelda.c) : 0;
    // El tamaño del granizo desempata; la supercelda es solo por ambiente y pesa menos.
    const lugar = p && s.flashes10 && c >= 2 ? (s.place ?? lugarDe(s.lon, s.lat)) : null;
    return p && lugar ? [{ s, p, lugar, orden: c * 100 + p.granizo.c * 10 + p.rafagas.c * 5 + p.supercelda.c * 3 + p.granizo.tam }] : [];
  }).sort((a, b) => b.orden - a.orden || b.s.perMin - a.s.perMin);
  return {
    n: xs.length,
    lista: xs.slice(0, tope).map(({ s, p, lugar }) => ({
      id: s.id, lon: s.lon, lat: s.lat, lugar, km: Math.round(distKm(lon, lat, s.lon, s.lat)), hacia: Math.round(bearing(lon, lat, s.lon, s.lat)),
      granizo: p.granizo, rafagas: p.rafagas, supercelda: p.supercelda, altura: p.altura, rayosMin: s.perMin,
    })),
  };
}

/** El globo más cercano (hasta 300 km) de las últimas 26 h. */
export function sondeoDe(d: SondeosResponse | null, lon: number, lat: number, now: number): SondeoCerca | null {
  const x = (d?.estaciones ?? [])
    .flatMap((e) => (e.sondeos[0] && now - Date.parse(e.sondeos[0].t) < 26 * 3600_000 ? [{ e, km: distKm(lon, lat, e.lon, e.lat) }] : []))
    .sort((a, b) => a.km - b.km)[0];
  return x && x.km <= 300 ? { nombre: x.e.nombre, km: Math.round(x.km), t: x.e.sondeos[0].t, cape: x.e.sondeos[0].cape } : null;
}
