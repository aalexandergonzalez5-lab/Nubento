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

/** SHIP del SPC. Devuelve null si falta algún dato. */
export function ship(mucape: number, wMu: number, lr75: number, t500C: number, shear: number, fzlAgl: number): number | null {
  if (![mucape, wMu, lr75, t500C, shear, fzlAgl].every(Number.isFinite)) return null;
  if (mucape <= 0) return 0;
  const s = Math.min(27, Math.max(7, shear));
  const w = Math.min(13.6, Math.max(11, wMu));
  const t = Math.min(-5.5, t500C);
  let v = (mucape * w * lr75 * -t * s) / 42_000_000;
  if (mucape < 1300) v *= mucape / 1300;
  if (lr75 < 5.8) v *= lr75 / 5.8;
  if (fzlAgl < 2400) v *= Math.max(0, fzlAgl) / 2400;
  return Math.max(0, v);
}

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
