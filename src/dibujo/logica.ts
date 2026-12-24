/** Las cuentas del modo análisis: suavizar el trazo, pasarlo a una capa del mapa y borrar. Sin mapa ni pantalla. */
import { FRENTE_COLOR } from '../../shared/sinoptica.ts';
import { centro, desde, km, kmTxt, medida, movimiento, proyeccion, vuelta } from './medir.ts';

export type Punto = [lng: number, lat: number];
export type Tipo = 'lapiz' | 'flecha' | 'poligono' | 'circulo' | 'frio' | 'caliente' | 'texto' | Medida;
/** Lo que se mide. Se dibuja igual que lo demás, con su cartel. */
export type Medida = 'regla' | 'area' | 'radio' | 'anillos' | 'veloc' | 'llega' | 'trueno';
export interface Trazo {
  k: Tipo;
  /** Círculo: centro y borde. Flecha: cola y punta. Texto: el lugar. */
  p: Punto[];
  color: string;
  /** Grosor en píxeles. */
  g: number;
  t?: string;
  /** Velocidad: la hora de la imagen en cada marca. Llegada: la de salida (ms). */
  h?: number[];
  /** Anillos: cada cuántos km. Llegada: km/h. Trueno: a cuántos km cayó. */
  v?: number;
}
type XY = [number, number];

const R = 180 / Math.PI;
/** Mercator de 0 a 1: en el plano del mapa los círculos salen redondos a cualquier latitud. */
export const aPlano = ([x, y]: Punto): XY => [x / 360 + 0.5, 0.5 - Math.asinh(Math.tan(y / R)) / (2 * Math.PI)];
export const aLugar = ([x, y]: XY): Punto => [(x - 0.5) * 360, Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI)) * R];

const lejos = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Distancia de un punto a un segmento. */
export function aSegmento(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const f = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return lejos(p, [a[0] + f * dx, a[1] + f * dy]);
}

/** Saca los puntos que no cambian la forma (Douglas-Peucker). */
export function simplificar(ps: XY[], tol: number): XY[] {
  if (ps.length < 3) return ps;
  const deja = new Uint8Array(ps.length);
  deja[0] = deja[ps.length - 1] = 1;
  const pila: [number, number][] = [[0, ps.length - 1]];
  for (let q = pila.pop(); q; q = pila.pop()) {
    let peor = tol, k = -1;
    for (let i = q[0] + 1; i < q[1]; i++) {
      const d = aSegmento(ps[i]!, ps[q[0]]!, ps[q[1]]!);
      if (d > peor) (peor = d), (k = i);
    }
    if (k > 0) (deja[k] = 1), pila.push([q[0], k], [k, q[1]]);
  }
  return ps.filter((_, i) => deja[i]);
}

/** Redondea las esquinas del pulso (Chaikin), sin mover las puntas. */
export function suavizar(ps: XY[], vueltas = 2): XY[] {
  let xs = ps;
  for (let v = 0; v < vueltas && xs.length > 2; v++) {
    const out: XY[] = [xs[0]!];
    for (let i = 0; i + 1 < xs.length; i++) {
      const [a, b] = [xs[i]!, xs[i + 1]!];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    xs = [...out, xs.at(-1)!];
  }
  return xs;
}

/** Todas las líneas de lo dibujado (los anillos son varias), en el plano. */
function contornos(z: Trazo): XY[][] {
  if (z.k === 'anillos') return [1, 2, 3].map((i) => vuelta(z.p[0]!, i * z.v!).map(aPlano));
  if (z.k === 'radio' || z.k === 'trueno') return [vuelta(z.p[0]!, z.k === 'trueno' ? z.v! : km(z.p[0]!, z.p[1]!)).map(aPlano)];
  if (z.k === 'veloc') { const m = movimiento(z); return [[m.a, m.b, ...proyeccion(z).map((x) => x.p)].map(aPlano)]; }
  return [contorno(z)];
}
/** El contorno de lo dibujado, en el plano. */
function contorno(z: Trazo): XY[] {
  const p = z.p.map(aPlano);
  if (z.k === 'poligono' || z.k === 'area') return [...p, p[0]!];
  if (z.k !== 'circulo') return p;
  const r = lejos(p[0]!, p[1]!);
  return Array.from({ length: 73 }, (_, i) => [p[0]![0] + r * Math.cos((i / 36) * Math.PI), p[0]![1] + r * Math.sin((i / 36) * Math.PI)]);
}

/**
 * Pasa la goma de `a` hasta `b` con radio `r` (en el plano). Del lápiz borra solo la parte tocada; lo demás sale entero.
 * Si no tocó nada devuelve la misma lista.
 */
export function borrar(zs: Trazo[], a: Punto, b: Punto, r: number): Trazo[] {
  const A = aPlano(a), B = aPlano(b);
  let cambio = false;
  const out = zs.flatMap((z): Trazo[] => {
    const toca = (p: XY) => aSegmento(p, A, B) <= (z.k === 'texto' ? r * 1.6 : r);
    // Puntos cada media goma: así un tramo largo y recto también se corta justo donde pasa.
    const finos = contornos(z).flatMap((c) => {
      const f: XY[] = [c[0]!];
      for (let i = 1; i < c.length; i++) {
        const n = Math.min(400, Math.max(1, Math.ceil(lejos(c[i - 1]!, c[i]!) / (r / 2))));
        for (let k = 1; k <= n; k++) f.push([c[i - 1]![0] + ((c[i]![0] - c[i - 1]![0]) * k) / n, c[i - 1]![1] + ((c[i]![1] - c[i - 1]![1]) * k) / n]);
      }
      return f;
    });
    if (!finos.some(toca)) return [z];
    cambio = true;
    if (z.k !== 'lapiz') return [];
    const partes: XY[][] = [[]];
    for (const p of finos) if (toca(p)) partes.push([]); else partes.at(-1)!.push(p);
    return partes.filter((q) => q.length > 1).map((q) => ({ ...z, p: simplificar(q, r / 40).map(aLugar) }));
  });
  return cambio ? out : zs;
}

export const FRENTES = { frio: FRENTE_COLOR.frio, caliente: FRENTE_COLOR.caliente };

/** Lo dibujado como capa del mapa. `q`: línea, relleno, punta, texto, guiones, marca o dato. */
export function aGeo(zs: Trazo[]): object {
  const fs: object[] = [];
  const f = (type: string, coordinates: unknown, q: string, z: Trazo, mas: object = {}) => fs.push({ type: 'Feature', properties: { q, k: z.k, c: z.color, g: z.g, ...mas }, geometry: { type, coordinates } });
  // El cartel va del lado de afuera de la línea, para no taparla.
  const dato = (p: Punto, t: string, z: Trazo, a = 'bottom') => f('Point', p, 'dato', z, { t, a, o: a === 'bottom' ? [0, -0.55] : a === 'top' ? [0, 0.55] : a === 'left' ? [0.75, 0] : [0, 0] });
  for (const z of zs) {
    if (z.k === 'regla' || z.k === 'llega') {
      f('LineString', z.p, 'linea', z);
      for (const p of z.p) f('Point', p, 'marca', z);
      dato(z.p.at(-1)!, medida(z).corto, z, z.p.at(-1)![1] < z.p.at(-2)![1] ? 'top' : 'bottom');
    } else if (z.k === 'area') {
      const c = contorno(z).map(aLugar);
      f('Polygon', [c], 'relleno', z);
      f('LineString', c, 'linea', z);
      dato(centro(z.p), medida(z).corto, z, 'center');
    } else if (z.k === 'radio' || z.k === 'trueno') {
      const c = contornos(z)[0]!.map(aLugar);
      f('Polygon', [c], 'relleno', z);
      f('LineString', c, 'linea', z);
      f('Point', z.p[0], 'marca', z);
      dato(c[0]!, medida(z).corto, z);
    } else if (z.k === 'anillos') {
      for (const i of [1, 2, 3]) f('LineString', vuelta(z.p[0]!, i * z.v!), 'linea', z), dato(desde(z.p[0]!, 0, i * z.v!), kmTxt(i * z.v!), z);
      f('Point', z.p[0], 'marca', z);
    } else if (z.k === 'veloc') {
      const m = movimiento(z), pr = proyeccion(z), baja = m.b[1] < m.a[1];
      f('LineString', [m.a, m.b], 'linea', z);
      if (pr.length) f('LineString', [m.b, ...pr.map((x) => x.p)], 'guion', z);
      for (const p of [m.a, m.b, ...pr.map((x) => x.p)]) f('Point', p, 'marca', z);
      // El cartel, atrás de la tormenta; las horas, adelante.
      dato(m.a, medida(z).corto, z, baja ? 'bottom' : 'top');
      for (const x of pr) dato(x.p, x.txt, z, Math.abs(Math.sin((m.g * Math.PI) / 180)) > 0.85 ? 'bottom' : 'left');
    } else if (z.k === 'texto') f('Point', z.p[0], 'texto', z, { t: z.t });
    else if (z.k === 'poligono' || z.k === 'circulo') {
      const c = contorno(z).map(aLugar);
      f('Polygon', [c], 'relleno', z);
      f('LineString', c, 'linea', z);
    } else {
      f('LineString', z.p, 'linea', z);
      if (z.k === 'flecha') {
        const [a, b] = [aPlano(z.p.at(-2)!), aPlano(z.p.at(-1)!)];
        f('Point', z.p.at(-1), 'punta', z, { r: (Math.atan2(b[0] - a[0], a[1] - b[1]) * 180) / Math.PI });
      }
    }
  }
  return { type: 'FeatureCollection', features: fs };
}

/** Lo guardado puede estar roto o ser de otra versión: queda solo lo que se entiende. */
export function leer(txt: string | null): Trazo[] {
  try {
    const x = JSON.parse(txt ?? '[]') as Trazo[];
    const n = (v: unknown, de: Tipo[], k: Tipo) => !de.includes(k) || (Number.isFinite(v) && (v as number) > 0);
    return x.filter((z) => Array.isArray(z.p) && n(z.v, ['anillos', 'llega', 'trueno'], z.k) && n(z.h?.[0], ['veloc', 'llega'], z.k) && (z.k !== 'veloc' || (n(z.h?.[1], ['veloc'], z.k) && z.h![0] !== z.h![1])) && z.p.length > (['texto', 'anillos', 'trueno'].includes(z.k) ? 0 : 1) && z.p.every((p) => p.length === 2 && p.every(Number.isFinite)) && /^#[0-9a-f]{6}$/.test(z.color));
  } catch {
    return [];
  }
}
