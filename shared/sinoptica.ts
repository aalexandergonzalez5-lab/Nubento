/**
 * Carta sinóptica: frentes, centros de alta y baja, isobaras y corriente en chorro, hora por hora. Sale del ECMWF
 * (server/providers/sinoptica) y de los frentes que publican el SMN y la Marina de Brasil, y se dibuja sobre el satélite.
 * Es un análisis de Nubento, no una carta oficial.
 */
export type TipoFrente = 'frio' | 'caliente' | 'quieto';
/** Servicios que marcan frentes a mano y los publican con coordenadas (server/providers/sinoptica/oficial.ts). */
export type FuenteFrente = 'SMN' | 'Marina de Brasil';
export interface Frente {
  k: TipoFrente;
  /** [lon, lat], siempre con el aire cálido a la izquierda del recorrido: los símbolos salen hacia donde avanza. */
  p: [number, number][];
  /** Cuánto del frente tiene nubes altas en la última imagen del satélite (0–1); solo en la hora de ahora. */
  nubes?: number;
  /** Lo marcó un servicio meteorológico a la hora `en` (ms); desde ahí lo mueve el modelo. */
  de?: FuenteFrente;
  en?: number;
}
export interface Centro {
  k: 'A' | 'B';
  lon: number;
  lat: number;
  hPa: number;
}
export interface CartaHora {
  t: number;
  frentes: Frente[];
  centros: Centro[];
}
/** Lo pesado de cada hora, que se pide aparte. */
export interface CartaLineas {
  isobaras: { hPa: number; p: [number, number][] }[];
  /** Viento fuerte a unos 10 km de altura (250 hPa): `n` 0, 1 o 2 (CHORRO_MS). */
  chorro: { n: number; p: [number, number][][] }[];
}
export interface SinopticaResponse {
  /** Corrida del modelo (ISO). */
  run: string;
  horas: CartaHora[];
  /** De qué análisis salen los frentes marcados que se ven ahora. */
  guia?: { de: FuenteFrente; t: number }[];
}
export const HORA_MS = 3600_000;
/** Cuánto para atrás y para adelante hay cartas (h). */
export const ATRAS_H = 24, ADELANTE_H = 48;
export const CHORRO_MS = [40, 55, 70] as const;
export const FRENTE_TEXT: Record<TipoFrente, string> = { frio: 'Frente frío', caliente: 'Frente cálido', quieto: 'Frente estacionario' };
export const FRENTE_COLOR: Record<TipoFrente, string> = { frio: '#38bdf8', caliente: '#fb7185', quieto: '#c4b5fd' };

/** La carta más cercana a `t` (null si queda a más de una hora). */
export function cartaDe<T extends { t: number }>(horas: T[], t: number): T | null {
  let b: T | null = null;
  for (const h of horas) if (!b || Math.abs(h.t - t) < Math.abs(b.t - t)) b = h;
  return b && Math.abs(b.t - t) <= HORA_MS ? b : null;
}

const KM = 111.32;
/** Distancia (km) de un punto a una línea y hacia dónde queda el punto más cercano (grados desde el norte). */
export function distanciaA(p: [number, number][], lon: number, lat: number): { km: number; rumbo: number } {
  const cx = Math.cos((lat * Math.PI) / 180) * KM;
  let km = Infinity, rumbo = 0;
  for (let i = 0; i + 1 < p.length; i++) {
    const ax = (p[i][0] - lon) * cx, ay = (p[i][1] - lat) * KM, dx = (p[i + 1][0] - lon) * cx - ax, dy = (p[i + 1][1] - lat) * KM - ay;
    const f = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const x = ax + f * dx, y = ay + f * dy, d = Math.hypot(x, y);
    if (d < km) (km = d), (rumbo = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360);
  }
  return { km, rumbo };
}

/** Se cuenta como «encima» a menos de esto. El modelo y la suavización no dan para más. */
export const ENCIMA_KM = 70;
export interface EnTuZona {
  /** El frente más cercano a esa hora. */
  cerca: { k: TipoFrente; km: number; rumbo: number; de?: FuenteFrente } | null;
  /** El próximo que pasaría por el lugar. */
  pasa: { k: TipoFrente; t: number } | null;
}
/** Qué pasa en un lugar desde la hora `t`: el frente más cerca y cuándo pasaría el próximo. */
export function enTuZona(horas: CartaHora[], t: number, lon: number, lat: number): EnTuZona {
  const cerca = (h: CartaHora) => {
    let b: EnTuZona['cerca'] = null;
    for (const f of h.frentes) {
      const d = distanciaA(f.p, lon, lat);
      if (!b || d.km < b.km) b = { k: f.k, de: f.de, ...d };
    }
    return b;
  };
  const hoy = cartaDe(horas, t), c = hoy && cerca(hoy);
  const sig = hoy ? horas.filter((h) => h.t >= hoy.t).map((h) => ({ t: h.t, c: cerca(h) })) : [];
  // El momento en que queda más cerca, no el primero en que roza.
  let i = sig.findIndex((x) => x.c && x.c.km <= ENCIMA_KM);
  while (i >= 0 && i + 1 < sig.length && sig[i + 1].c && sig[i + 1].c!.km < sig[i].c!.km) i++;
  return { cerca: c, pasa: i > 0 ? { k: sig[i].c!.k, t: sig[i].t } : null };
}
