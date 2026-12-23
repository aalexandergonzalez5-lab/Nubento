/**
 * Cuentas de tormenta a partir de los campos de un modelo, punto por punto.
 *
 * SHIP (Significant Hail Parameter), tal como lo define el Storm Prediction Center de NOAA
 * (https://www.spc.noaa.gov/exper/mesoanalysis/help/help_sigh.html):
 *   SHIP = [MUCAPE (J/kg) × razón de mezcla de la parcela MU (g/kg) × gradiente 700–500 hPa (°C/km)
 *           × (−T500 °C) × cortante 0–6 km (m/s)] / 42 000 000
 *   cortante limitada a 7–27 m/s, razón de mezcla a 11–13,6 g/kg, T500 = −5,5 °C si es más cálida; después:
 *   × MUCAPE/1300 si MUCAPE < 1300; × lr/5,8 si el gradiente < 5,8 °C/km; × fzl/2400 si la isoterma de 0 °C
 *   está a menos de 2400 m sobre el suelo. «SHIP no es un pronóstico de tamaño de granizo»; > 1 es ambiente
 *   favorable para granizo de 5 cm o más, > 4 muy alto.
 * Aproximación de Nubento: la razón de mezcla de la parcela más inestable se toma como la mayor entre 1000, 925
 * y 850 hPa (los niveles que publican los modelos), sin contar los que quedan bajo tierra.
 */

export const G = 9.80665;

/** Razón de mezcla (g/kg) desde la humedad específica (kg/kg). */
export const mixingRatio = (q: number) => (q / (1 - q)) * 1000;

export { ship } from '../../../shared/modelos.ts';

/** Viento a una altura (m sobre el nivel del mar) interpolando entre niveles (alturas crecientes). */
export function windAt(z: number, zs: number[], us: number[], vs: number[]): [number, number] | null {
  for (let i = 0; i < zs.length - 1; i++) {
    if (z >= zs[i] && z <= zs[i + 1]) {
      const f = (z - zs[i]) / (zs[i + 1] - zs[i] || 1);
      return [us[i] + f * (us[i + 1] - us[i]), vs[i] + f * (vs[i + 1] - vs[i])];
    }
  }
  return null;
}

/**
 * Cortante 0–6 km (m/s): diferencia entre el viento a 10 m y el viento a 6 km sobre el suelo, este interpolado
 * entre los niveles de presión que lo rodean (500 y 400 hPa casi siempre).
 */
export function shear06(u10: number, v10: number, ground: number, levelsZ: number[], levelsU: number[], levelsV: number[]): number | null {
  const w = windAt(ground + 6000, levelsZ, levelsU, levelsV);
  if (!w) return null;
  return Math.hypot(w[0] - u10, w[1] - v10);
}

/**
 * Cortante 0–1 km (m/s): viento a 1 km sobre el suelo menos el de 10 m. SPC (help_shr1): «0-1-km shear magnitudes
 * greater than 15-20 knots tend to favor supercell tornadoes». Los niveles bajo tierra no cuentan.
 */
export function shear01(u10: number, v10: number, ground: number, levelsZ: number[], levelsU: number[], levelsV: number[]): number | null {
  const zs = [ground + 10], us = [u10], vs = [v10];
  for (let k = 0; k < levelsZ.length; k++)
    if (levelsZ[k] > ground + 10 && Number.isFinite(levelsU[k])) {
      zs.push(levelsZ[k]);
      us.push(levelsU[k]);
      vs.push(levelsV[k]);
    }
  const w = windAt(ground + 1000, zs, us, vs);
  return w ? Math.hypot(w[0] - u10, w[1] - v10) : null;
}

/** Altura (m sobre el nivel del mar) donde la temperatura cruza 0 °C, de abajo hacia arriba. */
export function zeroLevel(zs: number[], tsC: number[]): number | null {
  if (tsC[0] <= 0) return zs[0];
  for (let i = 0; i < zs.length - 1; i++) {
    if (tsC[i] > 0 && tsC[i + 1] <= 0) return zs[i] + ((zs[i + 1] - zs[i]) * tsC[i]) / (tsC[i] - tsC[i + 1]);
  }
  return null;
}

/** Razón de mezcla (g/kg) desde el punto de rocío (°C) y la presión (hPa): presión de vapor de Bolton (1980, ec. 10). */
export function mixingRatioTd(tdC: number, pHpa: number): number {
  const e = 6.112 * Math.exp((17.67 * tdC) / (tdC + 243.5));
  return (622 * e) / (pHpa - e);
}

/**
 * WINDEX (McCann 1994, «WINDEX—A New Index for Forecasting Microburst Potential», Weather and Forecasting 9,
 * 532–541, ec. 6; copia en https://www.spc.noaa.gov/publications/mccann/windex.pdf):
 *   WI = 5 [H_M R_Q (Γ² − 30 + Q_L − 2 Q_M)]^0,5   (nudos)
 * H_M altura de la isoterma de fusión (km sobre el suelo); R_Q = Q_L/12, no mayor que 1; Γ gradiente de temperatura
 * entre el suelo y la isoterma de fusión (°C/km); Q_L razón de mezcla media del primer km (g/kg); Q_M razón de mezcla
 * en la isoterma de fusión (g/kg). Si lo de adentro de la raíz es negativo, WI = 0. Es la ráfaga máxima que podría
 * dar una tormenta en superficie (reventón), no un pronóstico de que la haya.
 */
export function windex(hmKm: number, gamma: number, qL: number, qM: number): number | null {
  if (![hmKm, gamma, qL, qM].every(Number.isFinite) || hmKm <= 0) return null;
  const rq = Math.min(1, qL / 12);
  const r = hmKm * rq * (gamma * gamma - 30 + qL - 2 * qM);
  return r > 0 ? 5 * Math.sqrt(r) : 0;
}

/** Valor de un perfil (alturas crecientes) a una altura, interpolado; null si queda afuera. */
export function profileAt(z: number, zs: number[], vs: number[]): number | null {
  for (let i = 0; i < zs.length - 1; i++)
    if (z >= zs[i] && z <= zs[i + 1]) return vs[i] + ((z - zs[i]) / (zs[i + 1] - zs[i] || 1)) * (vs[i + 1] - vs[i]);
  return null;
}

/** Promedio de un perfil entre z0 y z1 (por tramos, pesado por altura). */
export function profileMean(z0: number, z1: number, zs: number[], vs: number[]): number | null {
  const a = profileAt(z0, zs, vs), b = profileAt(z1, zs, vs);
  if (a === null || b === null) return null;
  const pz = [z0, ...zs.filter((z) => z > z0 && z < z1), z1];
  const pv = [a, ...vs.filter((_, i) => zs[i] > z0 && zs[i] < z1), b];
  let s = 0;
  for (let i = 0; i < pz.length - 1; i++) s += ((pv[i] + pv[i + 1]) / 2) * (pz[i + 1] - pz[i]);
  return s / (z1 - z0);
}

/** Temperatura potencial equivalente (K) de Bolton (1980): cuánta energía trae un aire. `tK`, `wG` (g/kg) y presión en hPa. */
export function thetaE(tK: number, wG: number, p: number): number {
  const w = Math.max(0.01, wG) / 1000, e = (p * w) / (0.622 + w);
  const l = Math.log(e / 6.112), td = (243.5 * l) / (17.67 - l) + 273.15;
  const tl = 1 / (1 / (Math.min(td, tK) - 56) + Math.log(tK / Math.min(td, tK)) / 800) + 56;
  return tK * (1000 / p) ** (0.2854 * (1 - 0.28 * w)) * Math.exp((3.376 / tl - 0.00254) * wG * (1 + 0.81 * w));
}

/** Base de la nube (m sobre el suelo) de un aire que sube desde 2 m: ~125 m por cada °C entre temperatura y rocío. */
export function lclM(tC: number, wG: number, p: number): number {
  const e = (p * wG) / (622 + wG), l = Math.log(Math.max(0.05, e) / 6.112);
  return 125 * Math.max(0, tC - (243.5 * l) / (17.67 - l));
}

/**
 * Helicidad 0–1 km (m²/s²) para una supercelda del hemisferio SUR, que se desvía a la izquierda del viento: movimiento de
 * Bunkers y otros (2000), viento medio 0–6 km más 7,5 m/s a la izquierda de la cortante 0–6 km. Positiva: favorece el giro.
 * El GFS publica una helicidad, pero con el movimiento del hemisferio norte: acá daría al revés, por eso no se usa.
 */
export const srh01Sur = (u10: number, v10: number, ground: number, levelsZ: number[], levelsU: number[], levelsV: number[]): number | null => perfilSur(u10, v10, ground, levelsZ, levelsU, levelsV, 1000)?.srh ?? null;
/**
 * Viento medio 0–6 km (mu, mv), cortante de Bunkers (cu, cv: de los primeros 500 m a 5,5–6 km) y helicidad de 0 a `hasta` metros, todo en m/s.
 * El movimiento que tendría una supercelda de este hemisferio es (mu, mv) más 7,5 m/s a la izquierda de (cu, cv).
 */
export function perfilSur(u10: number, v10: number, ground: number, levelsZ: number[], levelsU: number[], levelsV: number[], hasta: number): { mu: number; mv: number; cu: number; cv: number; srh: number } | null {
  const zs = [ground + 10], us = [u10], vs = [v10];
  for (let k = 0; k < levelsZ.length; k++)
    if (levelsZ[k] > zs[zs.length - 1] && Number.isFinite(levelsU[k])) (zs.push(levelsZ[k]), us.push(levelsU[k]), vs.push(levelsV[k]));
  const z0 = ground + 10, z6 = ground + 6000, top = windAt(z6, zs, us, vs), km = windAt(ground + hasta, zs, us, vs);
  const mu = profileMean(z0, z6, zs, us), mv = profileMean(z0, z6, zs, vs);
  const [cu, cv] = [profileMean(z0, ground + 500, zs, us), profileMean(z0, ground + 500, zs, vs)], [au, av] = [profileMean(ground + 5500, z6, zs, us), profileMean(ground + 5500, z6, zs, vs)];
  if (!top || !km || mu === null || mv === null || cu === null || cv === null || au === null || av === null) return null;
  const su = au - cu, sv = av - cv, s = Math.hypot(su, sv);
  if (s < 1) return { mu, mv, cu: su, cv: sv, srh: 0 };
  const sx = mu - (7.5 * sv) / s, sy = mv + (7.5 * su) / s;
  const hu = [...us.filter((_, i) => zs[i] < ground + hasta), km[0]], hv = [...vs.filter((_, i) => zs[i] < ground + hasta), km[1]];
  let h = 0;
  for (let i = 0; i < hu.length - 1; i++) h += (hu[i + 1] - sx) * (hv[i] - sy) - (hu[i] - sx) * (hv[i + 1] - sy);
  return { mu, mv, cu: su, cv: sv, srh: -h };
}

/** Más energía que esta no suma para tornados (J/kg): el GFS da a veces valores exagerados. Criterio de Nubento. */
const STP_CAPE_MAX = 3000;
/** Aire de la superficie hasta esto (K) más pobre que el de más arriba: la tormenta se alimenta desde el suelo. Criterio de Nubento. */
export const BASE_EN_SUELO_K = 3;
/**
 * Índice de tornado significativo (STP de capa fija; Thompson, Edwards y Mead 2004; topes como en MetPy, `significant_tornado`):
 *   (CAPE/1500) × ((2000 − base de la nube)/1000) × (helicidad 0–1 km/150) × (cortante 0–6 km/20)
 * base < 1000 m vale 1 y > 2000 m, 0; cortante < 12,5 m/s vale 0 y > 30 m/s, 1,5. Desde 1, ambiente favorable.
 * Dos cuidados propios: tope a la CAPE, y 0 si la tormenta no se alimentaría desde el suelo (`enSuelo`): de noche el aire de
 * abajo se enfría y el CAPE más inestable está arriba, donde casi no hay tornados.
 */
export function stp(cape: number, lcl: number, srh: number, shear: number, enSuelo: boolean): number | null {
  if (![cape, lcl, srh, shear].every(Number.isFinite)) return null;
  if (!enSuelo || shear < 12.5 || srh <= 0) return 0;
  return (Math.min(STP_CAPE_MAX, Math.max(0, cape)) / 1500) * ((2000 - Math.min(2000, Math.max(1000, lcl))) / 1000) * (srh / 150) * (Math.min(30, shear) / 20);
}
