/**
 * Lo demás que Nubento sabe de una tormenta, para juntarlo con el satélite y los modelos (shared/peligros.ts): lo que
 * miden las estaciones oficiales por donde pasa, el aire que tiene alrededor, el último globo, los ACP del SMN y los frentes.
 *
 * REGLA: todo esto solo SUMA, y los ACP ni eso: van de referencia. Que no haya estación, que no informe o que esté tranquila no dice nada de la tormenta: puede
 * caer granizo a 5 km y la estación no enterarse. Umbrales: criterio de Nubento, salvo las ráfagas (NWS, ver push/medido.ts).
 */
import type { EstacionMeteo } from '../shared/estaciones.ts';
import type { SuperficieModelo } from '../shared/inicio.ts';
import type { ModelDay } from '../shared/modelos.ts';
import type { Evidencia } from '../shared/peligros.ts';
import type { SondeosResponse } from '../shared/sondeos.ts';
import { distanciaA, FRENTE_TEXT, type Frente } from '../shared/sinoptica.ts';
import { baseNube } from '../shared/tipo-tormenta.ts';
import type { SatStorm } from '../shared/tormentas-sat.ts';
import type { WarningFeature } from '../shared/warnings.ts';
import { activeAt, warningsAtPoint } from '../src/warnings/logic.ts';
import { mixingRatio, thetaE } from './providers/modelos/calc.ts';
import { distKm, distToHull } from './push/reglas.ts';
import { LLUVIA_1H, RAFAGA_KMH } from './push/medido.ts';

const MIN = 60_000, HORA = 60 * MIN;
/** Hasta cuándo una medición habla de la tormenta que se ve (el SMN informa el cielo una vez por hora y
 * tarda en salir; la lluvia de la red hidrológica llega con 1 a 2 h). */
const VALE = { rafaga: 45 * MIN, cielo: 80 * MIN, lluvia: 150 * MIN } as const;
/** Cuánto más allá de la nube (o de la zona activa de una celda) puede estar la estación (km). */
const MARGEN = { nube: 10, celda: 15 } as const;
/** Bajón de temperatura (°C) en 75 min: aire frío que baja de la tormenta. */
export const BAJON_C = 7;
/** El aire de alrededor: a qué distancia se mira (km), cuántas estaciones hacen falta y cuánta más energía (K de θe) que en el modelo. */
const AIRE_KM = 120, AIRE_N = 2, AIRE_K = 5, AIRE_ALT = 900;
const GLOBO_KM = 250, GLOBO_MS = 9 * HORA, FRENTE_KM = 150;

export interface EstacionLista {
  e: EstacionMeteo;
  t: number;
  /** Cuánto bajó la temperatura en los últimos 75 min (°C). */
  bajon: number;
  /** Energía del aire medido menos la del modelo ahí a esa hora (K); null: no se puede comparar. */
  exceso: number | null;
}
const energia = (tC: number, hum: number, alt: number) => {
  const p = 1013.25 * (1 - alt / 44_330) ** 5.255, e = (6.112 * Math.exp((17.62 * tC) / (243.12 + tC)) * Math.max(1, hum)) / 100;
  return thetaE(tC + 273.15, mixingRatio((0.622 * e) / (p - 0.378 * e)), p);
};
const mojada = (e: EstacionMeteo) => /lluvia|tormenta|chaparr|llovizna|granizo|turbonada/i.test(e.cielo ?? '') || (e.lluvia?.que === 'hora' && e.lluvia.mm > 0) || (e.lluviaAhora ?? 0) > 0;

/** Lo de cada estación que no depende de la tormenta. `antes`: temperaturas anteriores [hora, °C]. */
export function preparar(es: EstacionMeteo[], antes: (id: string, desde: number) => [number, number | null][], modelo: (lon: number, lat: number, t: number) => Pick<SuperficieModelo, 'temp' | 'hum'> | null): EstacionLista[] {
  return es.map((e) => {
    const t = Date.parse(e.t);
    const ts = e.temp === null ? [] : antes(e.id, t - 75 * MIN).flatMap(([x, c]) => (c !== null && x < t ? [c] : []));
    const bajon = e.temp !== null && ts.length ? Math.max(0, Math.max(...ts) - e.temp) : 0;
    // El aire que ya pasó por la lluvia no es el que alimenta a la tormenta.
    const sirve = e.temp !== null && e.hum !== null && e.alt !== null && e.alt < AIRE_ALT && !mojada(e) && bajon < 3;
    const m = sirve ? modelo(e.lon, e.lat, t) : null;
    return { e, t, bajon, exceso: m ? energia(e.temp!, e.hum!, e.alt!) - energia(m.temp, m.hum, e.alt!) : null };
  });
}

/** Base de la nube (m) según lo medido cerca, donde no llueve: la del medio de las tres más cercanas a 60 km. null: nadie mide ahí. */
export function baseMedida(es: EstacionLista[], lon: number, lat: number, t: number): number | null {
  const b = es.filter((x) => x.e.temp !== null && x.e.hum !== null && Math.abs(t - x.t) <= 90 * MIN && x.bajon < 3 && !mojada(x.e))
    .map((x) => ({ km: distKm(x.e.lon, x.e.lat, lon, lat), m: baseNube(x.e.temp!, x.e.hum!) })).filter((x) => x.km <= 60).sort((p, q) => p.km - q.km).slice(0, 3).map((x) => x.m).sort((p, q) => p - q);
  return b.length ? b[(b.length - 1) >> 1] : null;
}

export interface Contexto {
  estaciones: EstacionLista[];
  avisos: WarningFeature[];
  sondeos: SondeosResponse | null;
  frentes: Frente[];
}

/** A cuánto pasó la tormenta de la estación: donde está ahora o donde estaba cuando se midió. */
function distancia(s: SatStorm, x: EstacionLista, t: number, r?: number): number {
  const d = (lon: number, lat: number) => (r === undefined ? distToHull(lon, lat, s.hull, s.cx, s.cy) : Math.max(0, distKm(lon, lat, s.lon, s.lat) - r));
  const { lon, lat } = x.e, ya = d(lon, lat);
  if (!s.motion || s.motion.kmh < 10) return ya;
  const km = (s.motion.kmh * (t - x.t)) / HORA, a = (s.motion.heading * Math.PI) / 180;
  return Math.min(ya, d(lon + (km * Math.sin(a)) / (111.32 * Math.cos((lat * Math.PI) / 180)), lat + (km * Math.cos(a)) / 111.32));
}

/** `r`: radio de la zona activa, si `s` es una celda (server/nucleos.ts). `d`: el día según los modelos ahí. */
export function evidenciaDe(c: Contexto, s: SatStorm, d: ModelDay | null, t: number, r?: number): Evidencia | null {
  // Sin rayos no hay tormenta: el viento de una estación abajo de una nube cualquiera no es de ella.
  if (!s.flashes10) return null;
  const out: Evidencia = { rafaga: 0, granizo: 0, bajon: false, aire: false, abajo: [], suma: [] };
  const lat0 = Math.min(s.lat, ...s.hull.map((p) => p[1])) - 1.5, lat1 = Math.max(s.lat, ...s.hull.map((p) => p[1])) + 1.5;
  const zona = c.estaciones.filter((x) => x.e.lat >= lat0 && x.e.lat <= lat1 && x.t <= t + 20 * MIN);
  const debajo = zona.filter((x) => t - x.t <= VALE.lluvia && distancia(s, x, t, r) <= (r === undefined ? MARGEN.nube : MARGEN.celda));
  const fresco = (x: EstacionLista, ms: number) => t - x.t <= ms;
  const raf = debajo.filter((x) => fresco(x, VALE.rafaga) && (x.e.rafaga ?? 0) >= RAFAGA_KMH[0]).sort((a, b) => b.e.rafaga! - a.e.rafaga!)[0];
  if (raf) {
    out.rafaga = raf.e.rafaga! >= RAFAGA_KMH[1] ? 2 : 1;
    out.abajo.push(`ráfagas ${out.rafaga > 1 ? 'muy fuertes' : 'fuertes'} en ${raf.e.nombre}`);
  }
  const gra = debajo.filter((x) => fresco(x, VALE.cielo) && /granizo/i.test(x.e.cielo ?? '')).map((x) => ({ x, n: /granizo(?! chico)/i.test(x.e.cielo!) ? 2 : 1 })).sort((a, b) => b.n - a.n)[0];
  if (gra) {
    out.granizo = gra.n as 1 | 2;
    out.abajo.push(`granizo${gra.n > 1 ? '' : ' chico'} en ${gra.x.e.nombre}`);
  }
  const baj = debajo.filter((x) => fresco(x, VALE.rafaga) && x.bajon >= BAJON_C).sort((a, b) => b.bajon - a.bajon)[0];
  if (baj) {
    out.bajon = true;
    out.abajo.push(`un bajón de temperatura en ${baj.e.nombre}`);
  }
  const llu = debajo.filter((x) => x.e.lluvia?.que === 'hora' && x.e.lluvia.mm >= LLUVIA_1H[0] && !(x.e.hum !== null && x.e.hum < 60)).sort((a, b) => b.e.lluvia!.mm - a.e.lluvia!.mm)[0];
  if (llu) {
    out.llueve = true;
    out.abajo.push(`mucha lluvia en una hora en ${llu.e.nombre}`);
  }

  // El aire que la alimenta: se mira alrededor, donde no llueve.
  const ex = zona.flatMap((x) => (x.exceso !== null && fresco(x, 90 * MIN) && distKm(x.e.lon, x.e.lat, s.lon, s.lat) <= AIRE_KM ? [x.exceso] : [])).sort((a, b) => a - b);
  if (ex.length >= AIRE_N && ex[(ex.length - 1) >> 1] >= AIRE_K) {
    out.aire = true;
    out.suma.push('las estaciones de alrededor miden un aire más cálido y húmedo que el de los modelos');
  }
  const globo = (c.sondeos?.estaciones ?? []).flatMap((e) => e.sondeos.flatMap((q) => {
    const edad = t - Date.parse(q.t), km = distKm(e.lon, e.lat, s.lon, s.lat);
    return q.cape !== null && edad >= 0 && edad <= GLOBO_MS && km <= GLOBO_KM ? [{ n: e.nombre, cape: q.cape, km }] : [];
  })).sort((a, b) => a.km - b.km)[0];
  if (globo && d?.cape != null && globo.cape >= 1000 && globo.cape >= 1.5 * d.cape) {
    out.aire = true;
    out.suma.push(`el globo de ${globo.n} midió más energía que los modelos`);
  }
  const acps = warningsAtPoint(c.avisos.filter((f) => f.properties.kind === 'acp' && activeAt(f, t)), s.lon, s.lat);
  // Solo de referencia: el aviso se muestra en la ficha y no cambia ninguna probabilidad.
  if (acps.length) out.suma.push('el SMN tiene un aviso a corto plazo ahí (de referencia: no cambia el cálculo)');
  const fr = c.frentes.map((f) => ({ f, km: distanciaA(f.p, s.lon, s.lat).km })).sort((a, b) => a.km - b.km)[0];
  if (fr && fr.km <= FRENTE_KM) out.suma.push(`está cerca de un ${FRENTE_TEXT[fr.f.k].toLowerCase()}`);
  return out.abajo.length || out.suma.length ? out : null;
}
