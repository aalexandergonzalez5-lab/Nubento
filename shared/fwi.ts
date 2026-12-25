/**
 * Índice de peligro de incendio canadiense (FWI): Van Wagner (1987), Forestry Technical Report 35, y Van Wagner y Pickett (1985), FTR 33. Con el largo del día
 * del hemisferio sur de Lawson y Armitage (2008), Weather Guide for the CFFDRS. Las tres humedades se arrastran de un día al otro: hojas y pasto seco (FFMC),
 * la capa de abajo (DMC) y la profunda (DC).
 */
export interface Codigos { ffmc: number; dmc: number; dc: number }
export const FWI_INICIO: Codigos = { ffmc: 85, dmc: 6, dc: 15 };
const DMC_L: Record<'n' | 'nt' | 'st' | 's', number[]> = {
  n: [6.5, 7.5, 9, 12.8, 13.9, 13.9, 12.4, 10.9, 9.4, 8, 7, 6],
  nt: [7.9, 8.4, 8.9, 9.5, 9.9, 10.2, 10.1, 9.7, 9.1, 8.6, 8.1, 7.8],
  st: [10.1, 9.6, 9.1, 8.5, 8.1, 7.8, 7.9, 8.3, 8.9, 9.4, 9.9, 10.2],
  s: [11.5, 10.5, 9.2, 7.9, 6.8, 6.2, 6.5, 7.4, 8.7, 10, 11.2, 11.8],
};
const DC_N = [-1.6, -1.6, -1.6, 0.9, 3.8, 5.8, 6.4, 5, 2.4, 0.4, -1.6, -1.6], DC_S = [6.4, 5, 2.4, 0.4, -1.6, -1.6, -1.6, -1.6, -1.6, 0.9, 3.8, 5.8];

/** Un día: temperatura (°C), humedad (%) y viento (km/h) del mediodía, y lluvia de las 24 h anteriores (mm). `mes`: 1 a 12. */
export function dia(a: Codigos, t: number, h: number, w: number, r: number, mes: number, lat: number): Codigos & { isi: number; bui: number; fwi: number } {
  h = Math.min(100, Math.max(0, h));
  // Hojas y pasto.
  let mo = (147.2 * (101 - a.ffmc)) / (59.5 + a.ffmc);
  if (r > 0.5) {
    const rf = r - 0.5;
    const suma = 42.5 * rf * Math.exp(-100 / (251 - mo)) * (1 - Math.exp(-6.93 / rf));
    mo = Math.min(250, mo + suma + (mo > 150 ? 0.0015 * (mo - 150) ** 2 * Math.sqrt(rf) : 0));
  }
  const calor = 0.18 * (21.1 - t) * (1 - Math.exp(-0.115 * h)), ed = 0.942 * h ** 0.679 + 11 * Math.exp((h - 100) / 10) + calor, ew = 0.618 * h ** 0.753 + 10 * Math.exp((h - 100) / 10) + calor;
  let m = mo;
  if (mo > ed) {
    const k = (0.424 * (1 - (h / 100) ** 1.7) + 0.0694 * Math.sqrt(w) * (1 - (h / 100) ** 8)) * 0.581 * Math.exp(0.0365 * t);
    m = ed + (mo - ed) * 10 ** -k;
  } else if (mo < ew) {
    const q = (100 - h) / 100, k = (0.424 * (1 - q ** 1.7) + 0.0694 * Math.sqrt(w) * (1 - q ** 8)) * 0.581 * Math.exp(0.0365 * t);
    m = ew - (ew - mo) * 10 ** -k;
  }
  const ffmc = Math.min(101, Math.max(0, (59.5 * (250 - m)) / (147.2 + m)));
  // La capa de abajo.
  const le = DMC_L[lat > 30 ? 'n' : lat > 10 ? 'nt' : lat > -10 ? 'nt' : lat > -30 ? 'st' : 's'][mes - 1];
  let p = a.dmc;
  if (r > 1.5) {
    const re = 0.92 * r - 1.27, mr0 = 20 + Math.exp(5.6348 - a.dmc / 43.43), b = a.dmc <= 33 ? 100 / (0.5 + 0.3 * a.dmc) : a.dmc <= 65 ? 14 - 1.3 * Math.log(a.dmc) : 6.2 * Math.log(a.dmc) - 17.2;
    p = Math.max(0, 244.72 - 43.43 * Math.log(mr0 + (1000 * re) / (48.77 + b * re) - 20));
  }
  const dmc = p + 1.894 * (Math.max(-1.1, t) + 1.1) * (100 - h) * le * 1e-4;
  // La profunda.
  let d = a.dc;
  if (r > 2.8) d = Math.max(0, a.dc - 400 * Math.log(1 + (3.937 * (0.83 * r - 1.27)) / (800 * Math.exp(-a.dc / 400))));
  const dc = d + Math.max(0, 0.36 * (Math.max(-2.8, t) + 2.8) + (lat > 20 ? DC_N[mes - 1] : lat > -20 ? 1.4 : DC_S[mes - 1])) / 2;
  // Qué tan rápido avanza, cuánto hay para quemar y el total.
  const mi = (147.2 * (101 - ffmc)) / (59.5 + ffmc), isi = 0.208 * Math.exp(0.05039 * w) * 91.9 * Math.exp(-0.1386 * mi) * (1 + mi ** 5.31 / 4.93e7);
  let bui = dmc + dc === 0 ? 0 : (0.8 * dc * dmc) / (dmc + 0.4 * dc);
  if (bui < dmc) bui = Math.max(0, dmc - (1 - (0.8 * dc) / (dmc + 0.4 * dc)) * (0.92 + (0.0114 * dmc) ** 1.7));
  const bb = 0.1 * isi * (bui > 80 ? 1000 / (25 + 108.64 * Math.exp(-0.023 * bui)) : 0.626 * bui ** 0.809 + 2);
  return { ffmc, dmc, dc, isi, bui, fwi: bb > 1 ? Math.exp(2.72 * (0.434 * Math.log(bb)) ** 0.647) : bb };
}
/** Cortes de las siete clases del sistema europeo EFFIS (Copernicus). */
export const FWI_CORTES = [5.2, 11.2, 21.3, 38, 50, 70] as const;
export const FWI_NIVEL = ['Muy bajo', 'Bajo', 'Moderado', 'Alto', 'Muy alto', 'Extremo', 'Muy extremo'] as const;
export const nivelFwi = (v: number) => FWI_CORTES.filter((c) => v >= c).length;
