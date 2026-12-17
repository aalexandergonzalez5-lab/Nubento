/**
 * Altura del sol: coseno del ángulo cenital en un lugar y momento, con la fórmula aproximada del Observatorio Naval
 * de EE. UU. (USNO, «Approximate Solar Coordinates»: error menor a 1°, de sobra para saber si es de día).
 */
const RAD = Math.PI / 180;

export function cosZenith(lat: number, lon: number, t: number): number {
  const d = t / 86_400_000 - 10_957.5; // días desde J2000.0 (1/1/2000 12:00 UTC)
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = 18.697374558 + 24.06570982441908 * d; // horas
  const h = (gmst * 15 + lon) * RAD - ra;
  return Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(h);
}
