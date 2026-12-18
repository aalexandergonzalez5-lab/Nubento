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

export type PrecipType = 'lluvia' | 'nieve' | 'aguanieve' | 'hielo' | 'engelante' | 'hielo-engelante';

export const PTYPE_WORD: Record<PrecipType, string> = {
  lluvia: 'lluvia',
  nieve: 'nieve',
  aguanieve: 'aguanieve (lluvia y nieve)',
  hielo: 'granizo fino / hielo',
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

/**
 * Colores de la precipitación que no es lluvia (la lluvia usa «Nubento · Lluvia»), en mm/h de agua: nieve en
 * blancos y lavandas (la lluvia débil ya es celeste: que no se confundan), aguanieve en rosas, hielo y lluvia engelante en ocres (raros en Argentina, que se distingan).
 */
export const PTYPE_STOPS: Record<Exclude<PrecipType, 'lluvia'>, [number, string][]> = {
  nieve: [
    [0.5, '#ffffff'],
    [1, '#e6e4ff'],
    [2.5, '#c9c3f5'],
    [5, '#a597ea'],
    [10, '#7c69d6'],
    [25, '#5641b8'],
  ],
  aguanieve: [
    [0.5, '#f9c6e4'],
    [2.5, '#f08cc6'],
    [10, '#d6459b'],
    [25, '#a01d6c'],
  ],
  hielo: [
    [0.5, '#f3d9a4'],
    [2.5, '#e0b060'],
    [10, '#c07a2a'],
    [25, '#8a4a12'],
  ],
  engelante: [
    [0.5, '#f3d9a4'],
    [2.5, '#e0b060'],
    [10, '#c07a2a'],
    [25, '#8a4a12'],
  ],
  'hielo-engelante': [
    [0.5, '#f3d9a4'],
    [2.5, '#e0b060'],
    [10, '#c07a2a'],
    [25, '#8a4a12'],
  ],
};
