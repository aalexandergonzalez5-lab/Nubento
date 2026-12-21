/** Reglas de la pestaña Ríos (sin DOM: se prueban solas). */
import { esActual, esRioDeLaPlata, type EstacionRio } from '../../shared/rios.ts';

export type FiltroRios = 'altos' | 'suben' | 'todas';

/** Distancia en km (alcanza para ordenar por cercanía). */
export function kmEntre(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const enAlerta = (e: EstacionRio) => (e.estado ?? 0) >= 2;
/** Hoy está por debajo del nivel de alerta, pero el INA prevé que llegue. */
export const alertaPrevista = (e: EstacionRio) => e.estado !== null && e.estado < 2 && !!e.pr?.alerta;

/** Cuánto está por encima (o por debajo) del nivel que corresponde, en metros; para ordenar. */
const exceso = (e: EstacionRio) => (e.h === null ? -99 : e.estado === 3 && e.evac !== null ? e.h - e.evac : e.alerta !== null ? e.h - e.alerta : -99);
const PAIS_ORDEN = { AR: 0, PY: 1, UY: 2, BR: 3 } as const;

export function listar(es: EstacionRio[], filtro: FiltroRios, pais: EstacionRio['pais'] | null): EstacionRio[] {
  const xs = es.filter((e) => !pais || e.pais === pais);
  const porEstado = (a: EstacionRio, b: EstacionRio) =>
    (b.estado ?? -1) - (a.estado ?? -1) || Number(alertaPrevista(b)) - Number(alertaPrevista(a)) || PAIS_ORDEN[a.pais] - PAIS_ORDEN[b.pais] || exceso(b) - exceso(a) || a.nombre.localeCompare(b.nombre, 'es');
  if (filtro === 'altos') return xs.filter((e) => enAlerta(e) || alertaPrevista(e)).sort(porEstado);
  // En el Río de la Plata el agua sube y baja con la marea: ahí "subió en 24 h" no quiere decir crecida.
  if (filtro === 'suben') return xs.filter((e) => (e.d24 ?? 0) >= 0.05 && !esRioDeLaPlata(e)).sort((a, b) => b.d24! - a.d24!);
  return xs.sort(porEstado);
}

export function cercanas(es: EstacionRio[], p: { lon: number; lat: number }, max: number, n: number): { e: EstacionRio; km: number }[] {
  return es
    .filter((e) => e.lon !== null && e.lat !== null)
    .map((e) => ({ e, km: kmEntre(p, { lon: e.lon!, lat: e.lat! }) }))
    .filter((x) => x.km <= max)
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}

/** La peor de las que están cerca y en alerta o más (para el botón de Inicio): misma distancia que las notificaciones. */
export const altaCerca = (es: EstacionRio[], p: { lon: number; lat: number }, now: number) =>
  cercanas(es.filter((e) => (enAlerta(e) || alertaPrevista(e)) && esActual(e, now)), p, 25, 20).sort((a, b) => (b.e.estado ?? 0) - (a.e.estado ?? 0) || a.km - b.km)[0]?.e ?? null;

/** Puertos del Río de la Plata en alerta o con alerta prevista. */
export const sudestada = (es: EstacionRio[], now: number) => es.filter((e) => esRioDeLaPlata(e) && esActual(e, now) && (enAlerta(e) || alertaPrevista(e)));
