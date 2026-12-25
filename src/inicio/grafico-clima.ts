/** Gráficos chicos de Climatología: barras o línea contra el cero, con la zona de lo posible si hay pronóstico. Se tocan para leer cada valor. */
export interface GrafClima {
  id: string;
  alt: string;
  /** [cómo se dice, valor]. Los de `prono` siguen a los medidos. */
  x: [string, number][];
  prono?: [string, number, number, number][];
  barras?: boolean;
  /** Cortes que se marcan con una línea: [valor, nombre]. */
  cortes?: [number, string][];
  marcas: [number, string][];
  /** Lo más chico que abarca el eje, y desde dónde. */
  tope: number;
  piso?: number;
  signo?: boolean;
  /** Los valores negativos en naranja: en la presión, abajo es El Niño. */
  alReves?: boolean;
  tx(v: number): string;
}
export const num = (v: number, d = 1, signo = true) => (Math.abs(v) < 0.5 / 10 ** d ? '' : v < 0 ? '−' : signo ? '+' : '') + Math.abs(v).toFixed(d).replace('.', ',');
const W = 340, H = 158, L = 28, B = 20, T = 8, AN = W - L - 10;
const largo = (g: GrafClima) => g.x.length + (g.prono?.length ?? 0);
const rango = (g: GrafClima): [number, number] => {
  const vs = [...g.x.map((p) => p[1]), ...(g.prono ?? []).flatMap((p) => [p[2], p[3]])], a = Math.ceil(Math.max(g.tope, ...vs));
  return [Math.floor(Math.min(g.piso ?? -a, ...vs)), a];
};
const X = (g: GrafClima, k: number) => L + 5 + (g.barras ? (k + 0.5) / largo(g) : k / Math.max(1, largo(g) - 1)) * AN;

export function dibujo(g: GrafClima): string {
  const [lo, hi] = rango(g), y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B), f = (k: number, v: number) => `${X(g, k).toFixed(1)} ${y(v).toFixed(1)}`, D = g.x.length, w = AN / largo(g), alto = hi - lo, cada = alto > 30 ? 10 : alto > 12 ? 5 : alto > 6 ? 2 : 1;
  let s = '';
  for (let v = lo; v <= hi; v++) if (v % cada === 0) s += `<path d="M${L} ${y(v).toFixed(1)}H${W}" class="${v ? 'oc-r' : 'oc-0'}"/><text x="${L - 5}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${v ? num(v, 0, g.signo !== false) : 0}</text>`;
  if (g.barras) s += g.x.map(([, v], k) => `<rect x="${(X(g, k) - w / 2 + 1).toFixed(1)}" y="${Math.min(y(0), y(v)).toFixed(1)}" width="${(w - 2).toFixed(1)}" height="${Math.max(0.8, Math.abs(y(v) - y(0))).toFixed(1)}" rx="1.5" class="${v < 0 !== !!g.alReves ? 'oc-neg' : 'oc-pos'}"/>`).join('');
  else {
    const p = g.prono ?? [], u = g.x[D - 1][1];
    // Relleno contra el cero: naranja arriba, azul abajo. Se entiende sin mirar los números.
    const id = `oc-${g.id}`, area = `M${X(g, 0).toFixed(1)} ${y(0).toFixed(1)}L${g.x.map((q, k) => f(k, q[1])).join('L')}L${X(g, D - 1).toFixed(1)} ${y(0).toFixed(1)}Z`;
    s += `<clipPath id="${id}a"><rect x="0" y="0" width="${W}" height="${y(0).toFixed(1)}"/></clipPath><clipPath id="${id}b"><rect x="0" y="${y(0).toFixed(1)}" width="${W}" height="${H}"/></clipPath><path d="${area}" class="oc-pos oc-re" clip-path="url(#${id}a)"/><path d="${area}" class="oc-neg oc-re" clip-path="url(#${id}b)"/>`;
    if (p.length) s += `<path d="M${f(D - 1, u)}${p.map((q, k) => `L${f(D + k, q[3])}`).join('')}${[...p].reverse().map((q, k) => `L${f(D + p.length - 1 - k, q[2])}`).join('')}Z" class="oc-ab"/><path d="M${f(D - 1, u)}${p.map((q, k) => `L${f(D + k, q[1])}`).join('')}" class="oc-li oc-pr"/>`;
    s += `<path d="M${g.x.map((q, k) => f(k, q[1])).join('L')}" class="oc-li"/><circle cx="${X(g, D - 1).toFixed(1)}" cy="${y(u).toFixed(1)}" r="4" class="oc-u"/>`;
  }
  s += (g.cortes ?? []).map(([v, t]) => `<path d="M${L} ${y(v).toFixed(1)}H${W}" class="oc-co"/><text x="${L + 4}" y="${(y(v) + (v < 0 ? 11 : -4)).toFixed(1)}" class="oc-ct">${t}</text>`).join('');
  s += g.marcas.map(([k, t]) => `<text x="${Math.max(L + 12, Math.min(W - 14, X(g, k))).toFixed(1)}" y="${H - 5}" text-anchor="middle">${t}</text>`).join('');
  return `<div class="oc-gr"><p data-oc-lee="${g.id}">Tocá el gráfico para ver cada valor</p><svg viewBox="0 0 ${W} ${H}" class="oc-svg" data-oc="${g.id}" role="img" aria-label="${g.alt}">${s}<path data-oc-cur class="oc-cur" hidden/></svg></div>`;
}
/** Lo que hay en ese lugar del gráfico (0 a 1 de ancho): texto y dónde va la línea. */
export function leer(g: GrafClima, en: number): { d: string; html: string } {
  const n = largo(g), q = (en * W - L - 5) / AN, k = Math.max(0, Math.min(n - 1, g.barras ? Math.floor(q * n) : Math.round(q * (n - 1)))), D = g.x.length, p = k >= D ? g.prono![k - D] : null, [t, v] = p ?? g.x[k];
  return { d: `M${X(g, k).toFixed(1)} ${T}V${H - B}`, html: `${t}: <b>${g.tx(v)}</b>${p ? ` (entre ${g.tx(p[2])} y ${g.tx(p[3])})` : ''}` };
}
