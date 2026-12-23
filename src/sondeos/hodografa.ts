/** Hodógrafa: el viento de cada altura visto desde arriba, hasta 9 km, con hacia dónde irían las superceldas. */
import { aZ, vientos, type Cuentas } from '../../shared/sondeo-calc.ts';
import type { PerfilResponse } from '../../shared/sondeos.ts';

const W = 360, H = 330, KT = 1 / 0.514444, CORTES = [0, 1000, 3000, 6000, 9000];
export const CAPAS = ['0 a 1 km', '1 a 3 km', '3 a 6 km', '6 a 9 km'];
const f = (n: number) => n.toFixed(1);

/** null si el globo no trajo viento seguido hasta los 3 km. */
export function hodografa(d: PerfilResponse, c: Cuentas): string | null {
  const vs = vientos(d.sondeo.niveles, c.perfil), techo = Math.min(9000, vs.at(-1)?.z ?? 0);
  if (techo < 3000 || !aZ(vs, 0)) return null;
  const en = (z: number) => { const q = aZ(vs, z)!; return { x: q.u * KT, y: q.v * KT }; };
  const tramos = CAPAS.map((_, i) => {
    const a = CORTES[i], b = Math.min(CORTES[i + 1], techo);
    return b <= a ? [] : [...Array.from({ length: Math.ceil((b - a) / 100) }, (_, k) => a + k * 100), b].map(en);
  });
  const tor = [['Izquierda', c.izq], ['Derecha', c.der], ['Media', c.media]].filter((q): q is [string, { u: number; v: number }] => !!q[1]).map(([n, q]) => ({ n, x: q.u * KT, y: q.v * KT }));
  // Encuadre: todo lo dibujado y el centro, con lugar para los rótulos.
  const todos = [...tramos.flat(), ...tor, { x: 0, y: 0 }], xs = todos.map((q) => q.x), ys = todos.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((W - 76) / Math.max(x1 - x0, 20), (H - 60) / Math.max(y1 - y0, 20)), cx = W / 2 - (k * (x0 + x1)) / 2, cy = H / 2 + (k * (y0 + y1)) / 2;
  const X = (q: { x: number }) => f(cx + q.x * k), Y = (q: { y: number }) => f(cy - q.y * k);
  const paso = k * 10 < 17 ? 20 : 10, lejos = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / k;
  const aros = Array.from({ length: Math.floor(lejos / paso) }, (_, i) => (i + 1) * paso);
  // Los números de los aros, hacia el lado con más lugar.
  const s = cy > H - cy ? -1 : 1;
  const num = aros.filter((r) => cy + s * r * k > 10 && cy + s * r * k < H - 6).map((r) => `<text x="${f(cx + 3)}" y="${f(cy + s * r * k + 3)}">${r}</text>`).join('');
  const linea = (q: { x: number; y: number }[]) => q.map((a, i) => `${i ? 'L' : 'M'}${X(a)} ${Y(a)}`).join('');
  const bajo = c.izq && [...tramos[0], ...tramos[1]];
  // Los puntos de 1, 3, 6 y 9 km, sin pisarse.
  const puestos: [number, number][] = [];
  const hitos = CORTES.filter((z) => z <= techo).map((z) => {
    const q = en(z), px = +X(q), py = +Y(q), libre = puestos.every(([a, b]) => Math.hypot(a - px, b - py) > 15);
    if (libre) puestos.push([px, py]);
    return `<circle cx="${px}" cy="${py}" r="3.4" class="ho-p"/>${libre ? `<text x="${px}" y="${py - 7}" text-anchor="middle" class="ho-z">${z ? `${z / 1000} km` : 'suelo'}</text>` : ''}`;
  }).join('');
  const marcas = tor.map((q, i) => { const izq = +X(q) > W - 70; return `<g class="ho-m${i ? '' : ' uno'}"><path d="M${X(q)} ${f(+Y(q) - 5)}l5 5-5 5-5-5Z"/><text x="${f(+X(q) + (izq ? -8 : 8))}" y="${f(+Y(q) + 3.5)}"${izq ? ' text-anchor="end"' : ''}>${q.n}</text></g>`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="sk ho" role="img" aria-label="Hodógrafa del viento desde el suelo hasta ${Math.round(techo / 1000)} km">
    <defs><clipPath id="ho-c"><rect width="${W}" height="${H}" rx="10"/></clipPath></defs>
    <g clip-path="url(#ho-c)"><g class="ho-a">${aros.map((r) => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * k)}"/>`).join('')}<path d="M0 ${f(cy)}H${W}M${f(cx)} 0V${H}"/></g>${num}
      ${bajo ? `<path d="${linea([{ x: c.izq!.u * KT, y: c.izq!.v * KT }, ...bajo])}Z" class="ho-h"/>` : ''}
      ${tramos.map((t, i) => (t.length ? `<path d="${linea(t)}" class="ho-l c${i}"/>` : '')).join('')}${hitos}${marcas}</g>
    <rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="10" class="sk-b"/></svg>`;
}
