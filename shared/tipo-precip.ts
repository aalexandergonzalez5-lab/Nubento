/**
 * Tipo de precipitación (lluvia, nieve, aguanieve, hielo, lluvia engelante) con el método de Bourgouin (2000,
 * «A method to determine precipitation types», Weather and Forecasting 15, 583–592), el que usa NOAA en sus
 * modelos. Umbrales y árbol de decisión tomados del código oficial de NOAA (UPP, CALWXT_BOURG.f, repositorio
 * NOAA-EMC/UPP en GitHub).
 *
 * Se mira la «energía» de cada capa del perfil de temperatura: área = g · Δz · ln(T / 273,15) (J/kg). Positiva en
 * capas sobre 0 °C (derriten), negativa bajo 0 °C (vuelven a congelar).
 *  - Sin capa cálida en altura (< 2 J/kg): nieve si la capa cálida pegada al suelo tiene < 5,6 J/kg, lluvia si
 *    tiene > 13,2; entre medio NOAA elige al azar: acá se dice «aguanieve» (mezcla), que es lo que significa.
 *  - Con capa cálida en altura: si la capa fría de abajo la vuelve a congelar (> 66 + 0,66 × capa cálida), hielo
 *    (granizo fino) o lluvia según la capa cálida del suelo; si la capa fría es débil (< 46 + 0,66 × capa cálida),
 *    lluvia engelante con el suelo bajo 0 °C (o lluvia); entre medio, «hielo o lluvia engelante».
 *
 * El perfil sale del modelo GFS: es lo que el modelo espera, no una medición.
 */

export type PrecipType = 'lluvia' | 'nieve' | 'aguanieve' | 'graupel' | 'hielo' | 'engelante' | 'hielo-engelante';

export const PTYPE_WORD: Record<PrecipType, string> = {
  lluvia: 'lluvia',
  nieve: 'nieve',
  aguanieve: 'aguanieve (lluvia y nieve)',
  graupel: 'graupel posible',
  hielo: 'granos de hielo',
  engelante: 'lluvia engelante',
  'hielo-engelante': 'hielo o lluvia engelante',
};

const G = 9.80665;
const T0 = 273.15;

/** Energías del perfil (J/kg) y temperatura en el suelo (K). */
export interface PtypeAreas {
  /** Capa cálida pegada al suelo. */
  surfw: number;
  /** Capas cálidas en altura (sobre la primera capa fría). */
  areape: number;
  /** Capas frías por debajo de la capa cálida más alta. */
  areane: number;
  /** Temperatura de la capa más baja (K). */
  tlow: number;
}

/**
 * Energías de un perfil ordenado de abajo hacia arriba (z en m, t en K), desde el suelo. Entre dos puntos la
 * temperatura varía en línea recta; si cruza 0 °C se parte la capa en el cruce.
 */
export function ptypeAreas(z: number[], t: number[]): PtypeAreas {
  const parts: { warm: boolean; area: number }[] = [];
  const add = (dz: number, tm: number) => {
    if (dz <= 0) return;
    parts.push({ warm: tm >= T0, area: Math.log(tm / T0) * G * dz });
  };
  for (let k = 0; k + 1 < z.length; k++) {
    const ta = t[k], tb = t[k + 1], dz = z[k + 1] - z[k];
    if ((ta >= T0) !== (tb >= T0) && ta !== tb) {
      const f = (ta - T0) / (ta - tb);
      add(dz * f, (ta + T0) / 2);
      add(dz * (1 - f), (T0 + tb) / 2);
    } else add(dz, (ta + tb) / 2);
  }
  let i = 0, surfw = 0;
  while (i < parts.length && parts[i].warm) surfw += parts[i++].area;
  let areape = 0, top = -1;
  for (let k = i; k < parts.length; k++)
    if (parts[k].warm) {
      areape += parts[k].area;
      top = k;
    }
  let areane = 0;
  for (let k = 0; k < top; k++) if (!parts[k].warm) areane += Math.abs(parts[k].area);
  return { surfw, areape, areane, tlow: t[0] };
}

/** Árbol de decisión de Bourgouin (como en el código de NOAA, sin el sorteo: el empate se nombra como mezcla). */
export function ptypeOf(a: PtypeAreas): PrecipType {
  const bySurf = (frozen: PrecipType, mix: PrecipType): PrecipType => (a.surfw < 5.6 ? frozen : a.surfw > 13.2 ? 'lluvia' : mix);
  if (a.areape < 2) return bySurf('nieve', 'aguanieve');
  if (a.areane > 66 + 0.66 * a.areape) return bySurf('hielo', 'hielo');
  const frz: PrecipType = a.tlow < T0 ? 'engelante' : 'lluvia';
  if (a.areane < 46 + 0.66 * a.areape) return frz;
  const ip = bySurf('hielo', 'hielo');
  return ip === 'lluvia' && frz === 'lluvia' ? 'lluvia' : 'hielo-engelante';
}

/** Cómo viaja y se guarda el tipo de cada celda: el lugar en esta lista (0: lluvia, o no se sabe). */
export const TIPOS = ['lluvia', 'nieve', 'aguanieve', 'graupel', 'hielo', 'engelante'] as const satisfies readonly PrecipType[];
export type TipoPintado = Exclude<(typeof TIPOS)[number], 'lluvia'>;
export const TIPO_CORTO: Record<TipoPintado, string> = { nieve: 'Nieve', aguanieve: 'Aguanieve', graupel: 'Graupel posible', hielo: 'Hielo', engelante: 'Lluvia engelante' };

/**
 * Bulbo húmedo (°C) hasta el que nieva, y hasta el que cae mezclada. De 75 448 observaciones de aeropuertos de Argentina y Chile
 * (2015–2024, docs/tipo-precipitacion.md). El bulbo húmedo junta temperatura y humedad: con aire seco nieva con más grados.
 */
export const TW_NIEVE = 0.2, TW_MEZCLA = 1.2;
/** Con rayos, por encima de TW_NIEVE y hasta este bulbo húmedo puede caer graupel: arriba, casi todo lo que se observa es granizo. */
export const TW_GRAUPEL = 6;
/** Hasta acá se le dice «graupel/granizo»: más de la mitad de lo que informaron los aeropuertos fue graupel o granizo chico. */
export const TW_FRIO = 9;

/** Bulbo húmedo (°C) con la fórmula de Stull (2011), a partir de la temperatura (°C) y la humedad (%). */
export function bulboHumedo(t: number, hr: number): number {
  const h = Math.min(99, Math.max(5, hr));
  return t * Math.atan(0.151977 * Math.sqrt(h + 8.313659)) + Math.atan(t + h) - Math.atan(h - 1.676331) + 0.00391838 * h ** 1.5 * Math.atan(0.023101 * h) - 4.686035;
}

/** Tipo en el suelo (lugar en TIPOS). `perfil`: lo que dice Bourgouin, solo para el hielo y la lluvia engelante. `rayos`: cayeron cerca. */
export function tipoEn(tw: number, perfil: PrecipType | null, rayos: boolean): number {
  if (!Number.isFinite(tw)) return 0;
  if (tw <= TW_NIEVE && perfil === 'hielo') return 4;
  if (tw <= TW_NIEVE && (perfil === 'engelante' || perfil === 'hielo-engelante')) return 5;
  if (tw <= TW_NIEVE) return 1;
  if (rayos && tw <= TW_GRAUPEL) return 3;
  return tw <= TW_MEZCLA ? 2 : 0;
}

/** Con frío, lo que cae de una tormenta suele ser graupel (bolitas blandas) o granizo chico: se nombran los dos. */
export const granizoTxt = (frio?: boolean) => (frio ? 'graupel/granizo' : 'granizo');
/** Un día frío según los modelos: ni a la tarde pasa de 12 °C. */
export function diaFrio(ds: { tmax: number | null }[]): boolean {
  const x = ds.flatMap((d) => d.tmax ?? []);
  return x.length > 0 && x.reduce((a, b) => a + b, 0) / x.length <= 12;
}
/** De junio a septiembre, los nombres fijos (botones, títulos) también. */
export const esInvierno = (ms = Date.now()) => { const m = new Date(ms).getUTCMonth(); return m >= 5 && m <= 8; };
export const GRANIZO_NOMBRE = esInvierno() ? 'Graupel/granizo' : 'Granizo';

/**
 * Colores de lo que no es lluvia (mm/h de agua): cada tipo, una familia que la lluvia no usa para esa intensidad. Nieve en lavandas,
 * aguanieve en rosas, graupel en turquesas, hielo en grises y lluvia engelante en ocres.
 */
const escala = (cs: string[]): [number, string][] => cs.map((c, i) => [[0.1, 0.5, 2.5, 10, 25][i], c]);
export const PTYPE_STOPS: Record<TipoPintado, [number, string][]> = {
  nieve: escala(['#ebe7ff', '#cfc3fd', '#a78bfa', '#7650e6', '#4c2fb0']),
  aguanieve: escala(['#fbcfe8', '#f7a8d4', '#ee70b5', '#d02a86', '#8f1259']),
  graupel: escala(['#c4f7ee', '#7debdb', '#22c3af', '#0d8a86', '#0e5a78']),
  hielo: escala(['#b4bbc6', '#8d96a5', '#69727f', '#4a5260', '#2d333d']),
  engelante: escala(['#f3d9a4', '#e6bd72', '#cf9440', '#a5661f', '#6e3d0e']),
};
