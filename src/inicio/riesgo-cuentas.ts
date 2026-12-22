/** Mapa de riesgo: cuentas sobre la grilla (sin dibujar nada). */
import { CAJA, CAPAS, PARTES, RIESGOS, SIN_DATO, type CapaRiesgo, type RiesgoId, type RiesgoResponse } from '../../shared/riesgo.ts';
import type { Chance } from '../../shared/modelos.ts';

export type Que = 'todo' | RiesgoId;
export type Datos = Pick<RiesgoResponse, 'fecha' | 'modelos' | 'partes'> & { g: Record<CapaRiesgo, Uint8Array> };
/** Lo que junta «Todo». El tornado se ve solo si se elige su mapa. */
const EN_TODO = RIESGOS.filter((r) => r !== 'tornado');
export const N = CAJA.ni * CAJA.nj;

export const leer = (r: RiesgoResponse): Datos => ({
  fecha: r.fecha, modelos: r.modelos, partes: r.partes,
  g: Object.fromEntries(CAPAS.map((k) => [k, Uint8Array.from(atob(r.capas[k]), (c) => c.charCodeAt(0))])) as Datos['g'],
});

const W = 420, KX = W / ((35 * Math.PI) / 180);
const my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** Punto en el dibujo de contorno.ts, y al revés. */
export const enMapa = (lon: number, lat: number): [number, number] => [((lon + 80) * Math.PI) / 180 * KX, (my(-15) - my(lat)) * KX];
export const deMapa = (x: number, y: number): [number, number] => [(x / KX) * (180 / Math.PI) - 80, (Math.atan(Math.sinh(my(-15) - y / KX)) * 180) / Math.PI];

/** Casilla de un lugar, o -1 si queda afuera. */
export function casilla(lon: number, lat: number): number {
  const i = Math.round((lon - CAJA.oeste) / CAJA.paso), j = Math.round((CAJA.norte - lat) / CAJA.paso);
  return i < 0 || j < 0 || i >= CAJA.ni || j >= CAJA.nj ? -1 : j * CAJA.ni + i;
}

/** Probabilidad 0–3 en una casilla: de un peligro o del mayor, en todo el día o en una parte (no más que la tormenta ahí). */
export function probEn(d: Datos, que: Que, parte: number | null, k: number): number {
  const c = que === 'todo' ? Math.max(...EN_TODO.map((r) => d.g[r][k])) : d.g[que][k];
  if (parte === null) return c;
  const p = d.g[`p${parte}` as CapaRiesgo][k];
  return p === SIN_DATO ? 0 : Math.min(c, p);
}
export const campo = (d: Datos, que: Que, parte: number | null) => Float32Array.from({ length: N }, (_, k) => probEn(d, que, parte, k));
export const campoTormenta = (d: Datos, parte: number | null) =>
  Float32Array.from(parte === null ? d.g.tormenta : d.g[`p${parte}` as CapaRiesgo].map((x) => (x === SIN_DATO ? 0 : x)));

/** Suaviza los escalones entre casillas (promedio 1-2-1, dos veces) para que el borde no salga cuadrado. */
export function suave(f: Float32Array): Float32Array {
  const { ni, nj } = CAJA;
  for (let v = 0; v < 2; v++)
    for (const [paso, largo, otro, salto] of [[1, ni, nj, ni], [ni, nj, ni, 1]]) {
      const o = new Float32Array(N);
      for (let b = 0; b < otro; b++)
        for (let a = 0; a < largo; a++) {
          const k = b * salto + a * paso;
          o[k] = (f[a ? k - paso : k] + 2 * f[k] + f[a < largo - 1 ? k + paso : k]) / 4;
        }
      f = o;
    }
  return f;
}

export function zonasDe(txt: string): Uint8Array {
  const z = new Uint8Array(N);
  let k = 0;
  for (const t of txt.split(' ')) { const [v, n] = t.split('.').map(Number); z.fill(v, k, (k += n)); }
  return z;
}

export interface Zona { nombre: string; donde: string; c: Chance; ids: RiesgoId[]; cuando: string; k: number; n: number }
const RUMBO = (ns: number, eo: number) => {
  const v = ns > 0.4 ? 'nor' : ns < -0.4 ? 'sud' : '', h = eo > 0.4 ? 'este' : eo < -0.4 ? 'oeste' : '';
  return v && h ? `${v === 'nor' && h === 'oeste' ? 'nor' : v}${h}` : v ? (v === 'nor' ? 'norte' : 'sur') : h || 'centro';
};
/** Provincias y países con probabilidad media o alta en una parte que se note (8 % de su superficie o más), de más a menos. */
export function resumenZonas(d: Datos, que: Que, parte: number | null, zonas: Uint8Array, nombres: readonly string[]): Zona[] {
  const de: number[][] = nombres.map(() => []);
  for (let k = 0; k < N; k++) if (zonas[k]) de[zonas[k] - 1].push(k);
  const out: Zona[] = [];
  de.forEach((ks, z) => {
    for (const c of [3, 2] as const) {
      const hit = ks.filter((k) => probEn(d, que, parte, k) >= c);
      if (hit.length < Math.max(2, ks.length * 0.08)) continue;
      const est = (xs: number[], f: (k: number) => number) => { const m = xs.reduce((a, k) => a + f(k), 0) / xs.length; return { m, sd: Math.sqrt(xs.reduce((a, k) => a + (f(k) - m) ** 2, 0) / xs.length) || 1 }; };
      const lon = (k: number) => k % CAJA.ni, lat = (k: number) => -Math.floor(k / CAJA.ni);
      const eo = est(ks, lon), ns = est(ks, lat), h = { x: est(hit, lon).m, y: est(hit, lat).m };
      const parcial = hit.length < ks.length * 0.6;
      const peso = (k: number) => EN_TODO.reduce((a, r) => a + probEn(d, r, parte, k), 0);
      const k = hit.reduce((a, b) => (peso(b) > peso(a) ? b : a));
      const ids = que === 'todo' ? EN_TODO.filter((r) => hit.filter((q) => probEn(d, r, parte, q) >= c).length >= hit.length * 0.3) : [que];
      const horas = [0, 1, 2, 3].map((h) => (d.partes[h] ? hit.filter((q) => probEn(d, que, h, q) >= c).length : 0)), tope = Math.max(...horas);
      const buenas = parte === null && tope ? horas.flatMap((x, h) => (x >= tope * 0.6 ? [`a la ${PARTES[h].toLowerCase()}`] : [])) : [];
      out.push({
        nombre: nombres[z], donde: parcial ? RUMBO((h.y - ns.m) / ns.sd, (h.x - eo.m) / eo.sd) : '', c, ids: ids.length ? ids : [EN_TODO.find((r) => probEn(d, r, parte, k) >= c)!],
        cuando: buenas.length && buenas.length < 4 ? buenas.join(' y ').replace(/ y (?=.* y )/g, ', ') : '', k, n: hit.length,
      });
      break;
    }
  });
  return out.sort((a, b) => b.c - a.c || b.n - a.n);
}
export const nombreZona = (z: Zona) => {
  const n = z.nombre === 'Brasil' ? 'Sur de Brasil' : z.nombre;
  return z.donde && z.nombre !== 'Brasil' ? `${z.donde[0].toUpperCase()}${z.donde.slice(1)} de ${n}` : n;
};
const PELIGRO: Record<RiesgoId, string> = { granizo: 'granizo grande', rafagas: 'ráfagas muy fuertes', supercelda: 'superceldas', tornado: 'ambiente para tornados', lluvia: 'lluvia fuerte' };
/** Los peligros de una zona, sin valores: esos se explican aparte (como.ts). */
export const dichoZona = (z: Zona) => z.ids.map((i) => PELIGRO[i]).join(', ').replace(/, ([^,]*)$/, ' y $1');
