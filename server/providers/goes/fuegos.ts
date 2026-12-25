/**
 * Incendios que detecta el GOES-19 cada 10 minutos (producto ABI-L2-FDCF de NOAA, ~2 MB): cada píxel con fuego, con su potencia y qué tan seguro es, y dónde las nubes
 * no dejan ver. Se lee en el proceso aparte (abi-proc.ts).
 */
import { SAT_REGION } from '../../../shared/satelite.ts';
import { h5, num, scanAngles, type GeoProj } from './abi.ts';

/** Grilla gruesa de lo que se alcanza a ver: 0 sin dato, 1 se ve, 2 tapado por nubes. */
export const VISTA = { paso: 0.1, W: Math.round((SAT_REGION.e - SAT_REGION.w) / 0.1), H: Math.round((SAT_REGION.n - SAT_REGION.s) / 0.1) } as const;
export interface Pixel { /** Fila y columna del satélite: el mismo pedazo de suelo en todas las imágenes. */ k: number; lon: number; lat: number; /** Potencia (MW), 0 si no la pudo medir. */ mw: number; /** 0 seguro o casi, 1 medio, 2 bajo. */ duda: 0 | 1 | 2 }
export interface Imagen { px: Pixel[]; vista: Uint8Array }

/** De ángulos de barrido a latitud y longitud (guía PUG de GOES-R, vol. 5, 4.2.8). */
export function lugarDe(p: GeoProj, x: number, y: number): [number, number] | null {
  const a = Math.sin(x) ** 2 + Math.cos(x) ** 2 * (Math.cos(y) ** 2 + ((p.req * p.req) / (p.rpol * p.rpol)) * Math.sin(y) ** 2), b = -2 * p.H * Math.cos(x) * Math.cos(y), c = p.H * p.H - p.req * p.req, d = b * b - 4 * a * c;
  if (d < 0) return null;
  const r = (-b - Math.sqrt(d)) / (2 * a), sx = r * Math.cos(x) * Math.cos(y), sy = -r * Math.sin(x), sz = r * Math.cos(x) * Math.sin(y);
  return [p.lon0 - (Math.atan(sy / (p.H - sx)) * 180) / Math.PI, (Math.atan(((p.req * p.req) / (p.rpol * p.rpol)) * (sz / Math.hypot(p.H - sx, sy))) * 180) / Math.PI];
}
/** Seguridad según el código de la NOAA: 10 a 15, y 30 a 35 si además ya estaba en imágenes anteriores. null: no es fuego. */
export const dudaDe = (m: number): 0 | 1 | 2 | null => { const q = m >= 30 && m <= 35 ? m - 20 : m; return q < 10 || q > 15 ? null : q === 15 ? 2 : q === 14 || q === 12 ? 1 : 0; };

export async function leerFuegos(path: string): Promise<Imagen> {
  const { File } = await h5(), f = new File(path, 'r'), g = SAT_REGION;
  try {
    const pr = f.get('goes_imager_projection')?.attrs, xv = f.get('x')?.attrs, yv = f.get('y')?.attrs, M = f.get('Mask'), P = f.get('Power'), Q = f.get('DQF');
    if (!pr || !xv || !yv || !M || !P || !Q) throw new Error('faltan variables en el archivo de incendios');
    const p: GeoProj = { H: num(pr.perspective_point_height?.value, NaN) + num(pr.semi_major_axis?.value, NaN), req: num(pr.semi_major_axis?.value, NaN), rpol: num(pr.semi_minor_axis?.value, NaN), lon0: num(pr.longitude_of_projection_origin?.value, NaN) };
    const xs = num(xv.scale_factor?.value, NaN), xo = num(xv.add_offset?.value, NaN), ys = num(yv.scale_factor?.value, NaN), yo = num(yv.add_offset?.value, NaN), n = M.shape[1];
    if (![p.H, p.req, p.rpol, p.lon0, xs, xo, ys, yo].every(Number.isFinite)) throw new Error('proyección incompleta');
    let r0 = Infinity, r1 = -1, c0 = Infinity, c1 = -1;
    for (let la = g.s; la <= g.n; la++) for (let lo = g.w; lo <= g.e; lo++) {
      const a = scanAngles(p, la, lo);
      if (!a) continue;
      const c = Math.round((a[0] - xo) / xs), r = Math.round((a[1] - yo) / ys);
      r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    }
    r0 = Math.max(0, r0); c0 = Math.max(0, c0); r1 = Math.min(M.shape[0] - 1, r1); c1 = Math.min(n - 1, c1);
    const w = c1 - c0 + 1, caja: [number, number][] = [[r0, r1 + 1], [c0, c1 + 1]], m = M.slice(caja), q = Q.slice(caja), mw = P.slice(caja), px: Pixel[] = [], vista = new Uint8Array(VISTA.W * VISTA.H), nubes = new Uint16Array(vista.length), todos = new Uint16Array(vista.length);
    for (let i = 0; i < m.length; i++) {
      const r = r0 + Math.floor(i / w), c = c0 + (i % w), du = dudaDe(m[i]);
      // Para las nubes alcanza con uno de cada tres.
      if (du === null && ((r + c) % 3 || (q[i] !== 1 && q[i] !== 2))) continue;
      const l = lugarDe(p, xo + c * xs, yo + r * ys);
      if (!l || l[0] < g.w || l[0] >= g.e || l[1] <= g.s || l[1] > g.n) continue;
      if (du !== null) px.push({ k: r * n + c, lon: Math.round(l[0] * 1000) / 1000, lat: Math.round(l[1] * 1000) / 1000, mw: mw[i] > 0 ? Math.round(mw[i]) : 0, duda: du });
      const v = Math.floor((g.n - l[1]) / VISTA.paso) * VISTA.W + Math.floor((l[0] - g.w) / VISTA.paso);
      todos[v]++;
      if (du === null && q[i] === 2) nubes[v]++;
    }
    for (let v = 0; v < vista.length; v++) vista[v] = !todos[v] ? 0 : nubes[v] * 2 > todos[v] ? 2 : 1;
    return { px, vista };
  } finally {
    f.close();
  }
}
/** Entre procesos viaja como bytes: cuántos píxeles, sus cinco números, y la vista. */
export function aBytes(x: Imagen): Uint8Array {
  const a = new Float64Array(1 + x.px.length * 5);
  a[0] = x.px.length;
  x.px.forEach((p, i) => a.set([p.k, p.lon, p.lat, p.mw, p.duda], 1 + i * 5));
  const out = new Uint8Array(a.byteLength + x.vista.length);
  out.set(new Uint8Array(a.buffer));
  out.set(x.vista, a.byteLength);
  return out;
}
export function deBytes(b: Uint8Array): Imagen {
  const u = Uint8Array.from(b), n = new Float64Array(u.buffer, 0, 1)[0], a = new Float64Array(u.buffer, 8, n * 5);
  return { px: Array.from({ length: n }, (_, i) => ({ k: a[i * 5], lon: a[i * 5 + 1], lat: a[i * 5 + 2], mw: a[i * 5 + 3], duda: a[i * 5 + 4] as 0 | 1 | 2 })), vista: u.slice(8 + n * 40) };
}
