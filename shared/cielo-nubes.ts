/**
 * El cielo desde un lugar: qué nubes hay alrededor, a qué altura del horizonte se ven y cuál está justo en una dirección. Sale
 * del recorte del satélite (relieve.ts): altura y espesor medidos, tipo según ISCCP (nubes.ts). El piso de cada nube es una
 * estimación por su tipo. Todo pasa en el celular: al servidor no le llega para dónde mira nadie.
 */
import { NUBE, tauDe, tipoNube, type NubeId } from './nubes.ts';
import { TIERRA_KM, aKm, alto, altoVisto, masAlto, type RelieveCuadro, type RelieveResponse } from './relieve.ts';
import { satTemp } from './satelite.ts';

const RAD = Math.PI / 180;
const suave = (a: number, b: number, x: number) => { const f = Math.max(0, Math.min(1, (x - a) / (b - a))); return f * f * (3 - 2 * f); };
/** Celda del cielo (km), como la del dato. */
const PASO = 5;
const TAPA = 3.6;

/** Distancia a los núcleos, en radios del más cercano. */
const enRadios = (ns: number[][], x: number, y: number) => ns.reduce((m, [nx, ny, r]) => Math.min(m, Math.hypot(x - nx, y - ny) / r), Infinity);
const enKm = (r: RelieveResponse, ns: RelieveCuadro['n']) => ns.map(([lon, lat, rr]) => [...aKm(r, lon, lat), Math.max(12, rr)]);

/** La nube para dibujar en 3D cuando hay altura y espesor medidos: techo, piso, temperatura y cuánto tapa (como relieve()). */
export function relieveMedido(cod: Uint8Array, r: RelieveResponse, ns: RelieveCuadro['n'], alt: Uint8Array, tau: Uint8Array): Float32Array {
  const { W, H } = r, nb = r.nubes!, out = new Float32Array(W * H * 4), ks = enKm(r, ns), f = r.step / nb.step, x0 = (r.w - nb.w) / nb.step, y0 = (nb.nn - r.nn) / nb.step;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, u = x0 + x * f, v = y0 + y * f, a = Math.floor(u), b = Math.floor(v);
      let h = 0, t = 0, w = 0;
      for (const [p, q, s] of [[a, b, (1 - u + a) * (1 - v + b)], [a + 1, b, (u - a) * (1 - v + b)], [a, b + 1, (1 - u + a) * (v - b)], [a + 1, b + 1, (u - a) * (v - b)]]) {
        const k = Math.max(0, Math.min(nb.H - 1, q)) * nb.W + Math.max(0, Math.min(nb.W - 1, p));
        if (!alt[k]) continue;
        h += (alt[k] / 10) * s; t += tauDe(tau[k]) * s; w += s;
      }
      const k = cod[i] ? satTemp(cod[i]) : 300;
      out[i * 4 + 2] = (k - 273.15) / 100;
      if (w < 0.05) { out[i * 4] = out[i * 4 + 1] = 1; continue; }
      h /= w; t /= w;
      // Con nube gruesa el infrarrojo da más detalle que la altura medida (cuadros de 10 km).
      if (h > 6 && t > TAPA) h = Math.max(h, alto(k, r.perfil));
      const [px, py] = aKm(r, r.w + x * r.step - r.par[0] * h, r.nn - y * r.step - r.par[1] * h), cerca = enRadios(ks, px, py), n = NUBE[tipoNube(h, t, cerca)];
      const col = 1 - suave(0.4, 1.1, cerca), capa = Math.max(0.3, h - n.grosor), piso = capa + (Math.min(1.3, h * 0.5) - capa) * col, medio = piso + (h - piso) * 0.7, c = w * (0.12 + 0.88 * suave(0, 5, t)), g = suave(0.04, 0.6, c);
      out[i * 4] = medio + (h - medio) * g;
      out[i * 4 + 1] = medio + (piso - medio) * g;
      out[i * 4 + 3] = c;
    }
  return out;
}

export interface Cielo {
  r: RelieveResponse;
  N: number;
  /** Por celda de 5 km, ya corridas a su lugar verdadero: techo y piso (km), espesor y tipo ('' : despejado). */
  techo: Float32Array;
  piso: Float32Array;
  tau: Float32Array;
  tipo: (NubeId | '')[];
}

export function armarCielo(r: RelieveResponse, ns: RelieveCuadro['n'], alt: Uint8Array, tau: Uint8Array): Cielo {
  const nb = r.nubes!, N = Math.round((2 * r.km) / PASO), n = N * N, c: Cielo = { r, N, techo: new Float32Array(n), piso: new Float32Array(n), tau: new Float32Array(n), tipo: new Array(n).fill('') }, ks = enKm(r, ns);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = -r.km + (i + 0.5) * PASO, y = -r.km + (j + 0.5) * PASO, lon = r.lon + x / (111.32 * Math.cos(r.lat * RAD)), lat = r.lat + y / 111.32;
      // De arriba para abajo: la primera altura que, corrida, cae sobre una nube de esa altura.
      for (let h = 20; h > 0; h -= 0.5) {
        const a = Math.round((lon + r.par[0] * h - nb.w) / nb.step), b = Math.round((nb.nn - lat - r.par[1] * h) / nb.step);
        if (a < 0 || b < 0 || a >= nb.W || b >= nb.H) continue;
        const k = b * nb.W + a, z = alt[k] / 10;
        if (!z || Math.abs(z - h) > 0.8) continue;
        const o = j * N + i, t = tauDe(tau[k]), id = tipoNube(z, t, enRadios(ks, x, y));
        c.techo[o] = z; c.tau[o] = t; c.tipo[o] = id;
        c.piso[o] = id === 'cb' ? Math.min(1.3, z / 2) : Math.max(0.2, z - NUBE[id].grosor);
        break;
      }
    }
  return c;
}

const celda = (c: Cielo, x: number, y: number) => {
  const i = Math.floor((x + c.r.km) / PASO), j = Math.floor((y + c.r.km) / PASO);
  return i < 0 || j < 0 || i >= c.N || j >= c.N ? -1 : j * c.N + i;
};
export interface Toque { tipo: NubeId; techo: number; piso: number; tau: number; d: number }
/** Lo que hay en una dirección (grados: rumbo y altura) desde `ojo` (km), de lo más cerca a lo más lejos. */
export function enDireccion(c: Cielo, az: number, alt: number, ojo: [number, number, number] = [0, 0, 0]): Toque[] {
  const s = Math.sin(az * RAD), k = Math.cos(az * RAD), t = Math.tan(Math.max(-89, Math.min(89, alt)) * RAD), z = (d: number) => ojo[2] + d * t + (d * d) / (2 * TIERRA_KM), out: Toque[] = [], P = 2;
  for (let d = 0; d < 2 * c.r.km; d += P) {
    const a = z(d), b = z(d + P), o = celda(c, ojo[0] + s * (d + P / 2), ojo[1] + k * (d + P / 2));
    if (o < 0 || (Math.min(a, b) > 20) || Math.max(a, b) < 0) break;
    if (!c.tipo[o] || Math.max(a, b) < c.piso[o] || Math.min(a, b) > c.techo[o]) continue;
    const u = out.at(-1);
    if (u && u.tipo === c.tipo[o]) { u.techo = Math.max(u.techo, c.techo[o]); u.tau = Math.max(u.tau, c.tau[o]); continue; }
    out.push({ tipo: c.tipo[o] as NubeId, techo: c.techo[o], piso: c.piso[o], tau: c.tau[o], d });
  }
  return out;
}
export const arriba = (c: Cielo): Toque | null => { const o = celda(c, 0, 0); return c.tipo[o] ? { tipo: c.tipo[o] as NubeId, techo: c.techo[o], piso: c.piso[o], tau: c.tau[o], d: 0 } : null; };

export interface Vecina extends Toque {
  /** Lugar (km desde el centro) y dónde se ve (grados). */
  x: number;
  y: number;
  az: number;
  alt: number;
  /** Hay otra nube gruesa adelante. */
  tapada: boolean;
  rayos?: number;
}

/** Las nubes para nombrar en el cielo: primero las tormentas y después una de cada tipo por lado, la más cercana. */
export function vecinas(c: Cielo, ns: RelieveCuadro['n'], max?: Float32Array): Vecina[] {
  const out: Vecina[] = [], poner = (tipo: NubeId, x: number, y: number, techo: number, piso: number, tau: number, rayos?: number) => {
    const d = Math.hypot(x, y), az = (Math.atan2(x, y) / RAD + 360) % 360, alt = altoVisto(tipo === 'cb' ? techo * 0.8 : (techo + piso) / 2, d);
    if (alt < 1 || alt > 80) return;
    const antes = enDireccion(c, az, alt).find((q) => q.tau > TAPA);
    out.push({ tipo, x, y, techo, piso, tau, d, az, alt, tapada: !!antes && antes.d < d - 12 && antes.tipo !== tipo, rayos });
  };
  // Los núcleos de una misma tormenta van con un solo cartel: el del que más rayos tiene.
  const cs: number[][] = [];
  for (const [lon, lat, r, pm] of [...ns].sort((a, b) => b[3] - a[3])) {
    const [x, y] = aKm(c.r, lon, lat), d = Math.hypot(x, y);
    if (cs.length > 4 || d > c.r.km * 0.95 || cs.some((q) => Math.hypot(q[0] - x, q[1] - y) < Math.max(30, d * 0.3))) continue;
    cs.push([x, y]);
    let h = max ? masAlto(max, c.r, x, y, r) : 0;
    const o = celda(c, x, y);
    if (o >= 0) h = Math.max(h, c.techo[o]);
    if (h) poner('cb', x, y, h, 1.3, 50, pm);
  }
  const mejor = new Map<string, [number, number, number]>(), cuenta = new Map<string, number>();
  for (let o = 0; o < c.tipo.length; o++) {
    const id = c.tipo[o];
    if (!id || id === 'cb') continue;
    const x = -c.r.km + ((o % c.N) + 0.5) * PASO, y = -c.r.km + (Math.floor(o / c.N) + 0.5) * PASO, d = Math.hypot(x, y), alt = altoVisto((c.techo[o] + c.piso[o]) / 2, d);
    // Muy lejos se ven aplastadas contra el horizonte: no se nombran.
    if (alt < 3 || alt > 75) continue;
    const k = `${id}${Math.round(((Math.atan2(x, y) / RAD + 360) % 360) / 60) % 6}`, m = mejor.get(k);
    cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
    if (!m || Math.abs(alt - 28) < Math.abs(m[2] - 28)) mejor.set(k, [x, y, alt]);
  }
  for (const [k, [x, y]] of [...mejor].sort((a, b) => cuenta.get(b[0])! - cuenta.get(a[0])!)) {
    if (out.length >= 10) break;
    if (cuenta.get(k)! < 2) continue;
    const o = celda(c, x, y), az = (Math.atan2(x, y) / RAD + 360) % 360, id = c.tipo[o] as NubeId;
    if (out.some((v) => Math.abs(((v.az - az + 540) % 360) - 180) < (v.tipo === id ? 50 : 14))) continue;
    poner(id, x, y, c.techo[o], c.piso[o], c.tau[o]);
  }
  return out;
}

/** Para las nubes 3D: en cada sector, el tipo que más hay, en el lugar donde está más junto. */
export function repartidas(c: Cielo, R = c.r.km * 0.8): (Toque & { x: number; y: number })[] {
  const S = 4, votos = new Map<string, number[]>(), out: (Toque & { x: number; y: number })[] = [];
  for (let o = 0; o < c.tipo.length; o++) {
    const id = c.tipo[o], i = o % c.N, j = Math.floor(o / c.N), x = -c.r.km + (i + 0.5) * PASO, y = -c.r.km + (j + 0.5) * PASO;
    if (!id || id === 'cb' || Math.hypot(x, y) > R) continue;
    const k = `${Math.floor((i * S) / c.N)},${Math.floor((j * S) / c.N)}|${id}`;
    votos.set(k, [...(votos.get(k) ?? []), o]);
  }
  const hechos = new Set<string>();
  for (const [k, os] of [...votos].sort((a, b) => b[1].length - a[1].length)) {
    const s = k.split('|')[0];
    if (hechos.has(s) || os.length < 12) continue;
    hechos.add(s);
    const id = c.tipo[os[0]], junto = (o: number) => { let n = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (c.tipo[o + b * c.N + a] === id) n++; return n; }, o = os.reduce((m, q) => (junto(q) > junto(m) ? q : m));
    out.push({ tipo: id as NubeId, techo: c.techo[o], piso: c.piso[o], tau: c.tau[o], d: 0, x: -c.r.km + ((o % c.N) + 0.5) * PASO, y: -c.r.km + (Math.floor(o / c.N) + 0.5) * PASO });
  }
  return out;
}

/** Diferencia entre el norte de la brújula y el verdadero (grados, modelo IGRF para enero de 2027), de −80 a −45 de longitud y −15 a −60 de latitud, cada 5°. */
const DECL = [
  [-0.4, -4.5, -8.8, -13, -16.5, -19.4, -21.5, -22.8], [1.5, -2.8, -7.3, -11.6, -15.6, -18.8, -21.2, -22.8], [3.7, -0.5, -5.1, -9.7, -13.9, -17.5, -20.2, -22.2],
  [6.3, 2.1, -2.5, -7.2, -11.6, -15.4, -18.5, -20.7], [9.1, 5, 0.4, -4.2, -8.7, -12.6, -15.9, -18.3], [12, 8, 3.6, -0.9, -5.2, -9.1, -12.4, -15],
  [14.7, 10.9, 6.8, 2.6, -1.5, -5.2, -8.4, -11], [17.3, 13.7, 10, 6.1, 2.4, -1.1, -4.1, -6.7], [19.7, 16.4, 12.9, 9.5, 6.1, 2.9, 0, -2.5], [22.2, 19.1, 15.9, 12.7, 9.5, 6.6, 3.8, 1.2],
];
export function declinacion(lon: number, lat: number): number {
  const x = Math.max(0, Math.min(6.999, (lon + 80) / 5)), y = Math.max(0, Math.min(8.999, (-15 - lat) / 5)), i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  return (DECL[j][i] * (1 - u) + DECL[j][i + 1] * u) * (1 - v) + (DECL[j + 1][i] * (1 - u) + DECL[j + 1][i + 1] * u) * v;
}

export type V3 = [number, number, number];
/** Hacia dónde mira la cámara de atrás y dónde queda «arriba» de la pantalla (x este, y norte, z arriba), con los ángulos del celular. */
export function ejesCelu(alfa: number, beta: number, gama: number, pantalla = 0): { adelante: V3; arriba: V3 } {
  const [a, b, g, s] = [alfa, beta, gama, pantalla].map((v) => v * RAD), cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  // Columnas de Rz(alfa)·Rx(beta)·Ry(gama), como lo define la norma de orientación del W3C.
  const X: V3 = [cA * cG - sA * sB * sG, sA * cG + cA * sB * sG, -cB * sG], Y: V3 = [-sA * cB, cA * cB, sB], Z: V3 = [cA * sG + sA * sB * cG, sA * sG - cA * sB * cG, cB * cG];
  // Con la pantalla girada, «arriba» es otro borde del celular.
  return { adelante: [-Z[0], -Z[1], -Z[2]], arriba: [0, 1, 2].map((k) => Y[k] * Math.cos(s) + X[k] * Math.sin(s)) as V3 };
}
/** Los dos ejes, como rumbo, altura y giro de la cámara (grados). */
export function aCamara(f: V3, u: V3): { az: number; alt: number; giro: number } {
  const az = Math.atan2(f[0], f[1]), alt = Math.asin(Math.max(-1, Math.min(1, f[2]))), r: V3 = [Math.cos(az), -Math.sin(az), 0], v: V3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const p = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return { az: (az / RAD + 360) % 360, alt: alt / RAD, giro: Math.atan2(p(u, r), p(u, v)) / RAD };
}
