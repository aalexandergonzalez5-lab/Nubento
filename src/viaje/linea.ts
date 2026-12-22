/** Pedacitos de la línea del viaje por kilómetro (sin DOM: se prueba solo). */
const R = 6371, rad = Math.PI / 180;
const km = ([a, b]: [number, number], [c, d]: [number, number]) => {
  const h = Math.sin(((d - b) * rad) / 2) ** 2 + Math.cos(b * rad) * Math.cos(d * rad) * Math.sin(((c - a) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};
/** La parte de la línea entre dos kilómetros. Un punto solo se estira un poco para que se vea. */
export function recorte(linea: [number, number][], desde: number, hasta: number): [number, number][] {
  const d = Math.max(0, hasta - desde < 3 ? desde - 1.5 : desde), h = hasta - desde < 3 ? hasta + 1.5 : hasta;
  const out: [number, number][] = [];
  let k = 0;
  for (let i = 1; i < linea.length; i++) {
    const a = linea[i - 1], b = linea[i], l = km(a, b);
    const en = (x: number): [number, number] => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x];
    if (l && k + l >= d && k <= h) {
      if (!out.length) out.push(en(Math.max(0, (d - k) / l)));
      out.push(en(Math.min(1, (h - k) / l)));
    }
    k += l;
  }
  return out;
}
