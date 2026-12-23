/** Mapa de riesgo: cuentas sobre la grilla (sin dibujar nada). */
import { contours } from 'd3-contour';
import { CAJA, CAPAS, enParte, PARTES, parteDe, partesVivas, RIESGOS, SIN_DATO, VIVAS, type CapaRiesgo, type RiesgoId, type RiesgoResponse, type RiesgoVivoResponse } from '../../shared/riesgo.ts';
import { gradoDe, type Chance, type Grado } from '../../shared/modelos.ts';

export type Que = 'todo' | 'tormenta' | 'potencial' | RiesgoId;
/** Los colores de la tormenta a secas: solo qué tan probable es (baja, media o alta), no qué tan fuerte. */
export const GRADO_TORMENTA = [0, 2, 3, 4] as const;
export type Datos = Pick<RiesgoResponse, 'fecha' | 'modelos' | 'partes'> & { /** Desde qué parte del día cuenta el total (hoy, la de ahora). */ desde?: number; g: Record<CapaRiesgo, Uint8Array>; /** Lo que suman las tormentas de ahora, y las partes del día en que están. */ v?: { hora: number; partes: number[]; g: Record<(typeof VIVAS)[number], Uint8Array> } | null };
export const N = CAJA.ni * CAJA.nj;

const bytes = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
export function leerVivo(r: RiesgoVivoResponse, fecha: string): Datos['v'] {
  if (!r.hora || !r.capas) return null;
  const hora = Date.parse(r.hora), c = r.capas;
  return { hora, partes: partesVivas(hora, fecha), g: Object.fromEntries(VIVAS.map((k) => [k, c[k] ? bytes(c[k]) : new Uint8Array(N)])) as NonNullable<Datos['v']>['g'] };
}
export const leer = (r: RiesgoResponse): Datos => ({
  fecha: r.fecha, modelos: r.modelos, partes: r.partes,
  g: Object.fromEntries(CAPAS.map((k) => [k, r.capas[k] ? bytes(r.capas[k]) : new Uint8Array(N).fill(SIN_DATO)])) as Datos['g'],
});

/** Casilla de un lugar, o -1 si queda afuera. */
export function casilla(lon: number, lat: number): number {
  const i = Math.round((lon - CAJA.oeste) / CAJA.paso), j = Math.round((CAJA.norte - lat) / CAJA.paso);
  return i < 0 || j < 0 || i >= CAJA.ni || j >= CAJA.nj ? -1 : j * CAJA.ni + i;
}

/** Lo que suman las tormentas de ahora en una casilla (solo a la parte del día en que están). */
export function vivoCasilla(d: Datos, que: Que, parte: number | null, k: number): number {
  const v = d.v;
  if (!v || (parte !== null && !v.partes.includes(parte)) || que === 'potencial') return 0;
  if (que === 'tormenta') return GRADO_TORMENTA[v.g.tormenta[k]] ?? 0;
  return que === 'todo' ? Math.max(v.g.rgranizo[k], v.g.rrafagas[k], v.g.rsupercelda[k], v.g.rlluvia[k]) : v.g[`r${que}`][k];
}
/** Nivel 0–6 en una casilla: lo que dan los modelos o, si es más, lo que traen las tormentas de ahora. */
export const nivelEn = (d: Datos, que: Que, parte: number | null, k: number): number => Math.max(porModelos(d, que, parte, k), vivoCasilla(d, que, parte, k));
/** Las partes que se miran: una, o las que quedan del día. */
const partes = (d: Datos, parte: number | null) => (parte !== null ? [parte] : [0, 1, 2, 3].filter((h) => h >= (d.desde ?? 0)));
const enMapa = (d: Datos, t: 'p' | 'q' | 's' | 'u', h: number, k: number) => d.g[`${t}${h}` as CapaRiesgo][k];
/** De un peligro o del mayor, en esas horas (shared/riesgo.ts, enParte). Si del día no se sabe alguna parte, lo del día entero. */
function porModelos(d: Datos, que: Que, parte: number | null, k: number): number {
  const hs = partes(d, parte);
  let m = 0;
  if (que === 'potencial') {
    for (const h of hs) { const q = enMapa(d, 'u', h, k); if (q !== SIN_DATO && q > m) m = q; }
    return m;
  }
  if (que === 'tormenta') {
    const ps = hs.map((h) => (d.partes[h] ? enMapa(d, 'p', h, k) : SIN_DATO)), c = !ps.includes(SIN_DATO) ? Math.max(...ps) : parte === null ? d.g.tormenta[k] : 0;
    return GRADO_TORMENTA[c as Chance] ?? 0;
  }
  const rs = que === 'todo' ? RIESGOS : [que], entero = parte === null && hs.some((h) => !d.partes[h] || enMapa(d, 'p', h, k) === SIN_DATO);
  for (const r of rs) {
    // Lo guardado antes no trae la fuerza: vale «clara».
    const f = d.g[`f${r}`][k], de = (c: number) => gradoDe(c, f === SIN_DATO ? 1 : f);
    if (entero) { m = Math.max(m, de(d.g[r][k])); continue; }
    for (const h of hs) {
      const p = enMapa(d, 'p', h, k), q = enMapa(d, 'q', h, k);
      // Las superceldas, con el ambiente de esas horas si se sabe.
      const s = r === 'supercelda' ? enMapa(d, 's', h, k) : SIN_DATO;
      if (p !== SIN_DATO && p) m = Math.max(m, de(enParte(r, s === SIN_DATO ? d.g[r][k] : s, p, q === SIN_DATO ? null : q)));
    }
  }
  return m;
}
/** De las severas que se vieron, cuántas cayeron donde el mapa daba «medio» o más en esas horas (la casilla o una de al lado). */
export const acertadas = (d: Datos, ts: { t: number; lon: number; lat: number }[]) =>
  ts.filter((s) => {
    const k = casilla(s.lon, s.lat), h = parteDe(s.t);
    return k >= 0 && [0, 1, -1, CAJA.ni, -CAJA.ni].some((o) => k + o >= 0 && k + o < N && nivelEn(d, 'todo', d.partes[h] ? h : null, k + o) >= 3);
  }).length;
export const campo = (d: Datos, que: Que, parte: number | null) => Float32Array.from({ length: N }, (_, k) => porModelos(d, que, parte, k));
export const campoTormenta = (d: Datos, parte: number | null) =>
  Float32Array.from(d.g.tormenta, (x, k) => {
    const ps = partes(d, parte).map((h) => (d.partes[h] ? enMapa(d, 'p', h, k) : SIN_DATO));
    return !ps.includes(SIN_DATO) ? Math.max(...ps) : parte === null ? x : 0;
  });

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

export interface Zona { nombre: string; donde: string; c: Grado; ids: RiesgoId[]; cuando: string; k: number; n: number }
const RUMBO = (ns: number, eo: number) => {
  const v = ns > 0.4 ? 'nor' : ns < -0.4 ? 'sud' : '', h = eo > 0.4 ? 'este' : eo < -0.4 ? 'oeste' : '';
  return v && h ? `${v === 'nor' && h === 'oeste' ? 'nor' : v}${h}` : v ? (v === 'nor' ? 'norte' : 'sur') : h || 'centro';
};
/** Provincias y países con riesgo medio o más en una parte que se note (8 % de su superficie o más), de más a menos. */
export function resumenZonas(d: Datos, que: Que, parte: number | null, zonas: Uint8Array, nombres: readonly string[]): Zona[] {
  const de: number[][] = nombres.map(() => []);
  for (let k = 0; k < N; k++) if (zonas[k]) de[zonas[k] - 1].push(k);
  const out: Zona[] = [];
  de.forEach((ks, z) => {
    for (const c of [6, 5, 4, 3] as const) {
      const hit = ks.filter((k) => nivelEn(d, que, parte, k) >= c);
      if (hit.length < Math.max(2, ks.length * 0.08)) continue;
      const est = (xs: number[], f: (k: number) => number) => { const m = xs.reduce((a, k) => a + f(k), 0) / xs.length; return { m, sd: Math.sqrt(xs.reduce((a, k) => a + (f(k) - m) ** 2, 0) / xs.length) || 1 }; };
      const lon = (k: number) => k % CAJA.ni, lat = (k: number) => -Math.floor(k / CAJA.ni);
      const eo = est(ks, lon), ns = est(ks, lat), h = { x: est(hit, lon).m, y: est(hit, lat).m };
      const parcial = hit.length < ks.length * 0.6;
      const peso = (k: number) => (que === 'potencial' ? 0 : 1) * RIESGOS.reduce((a, r) => a + nivelEn(d, r, parte, k), 0);
      const k = hit.reduce((a, b) => (peso(b) > peso(a) ? b : a));
      const ids = que === 'todo' ? RIESGOS.filter((r) => hit.filter((q) => nivelEn(d, r, parte, q) >= c).length >= hit.length * 0.3) : [que as RiesgoId];
      const horas = [0, 1, 2, 3].map((h) => (d.partes[h] && h >= (d.desde ?? 0) ? hit.filter((q) => nivelEn(d, que, h, q) >= c).length : 0)), tope = Math.max(...horas);
      const buenas = parte === null && tope ? horas.flatMap((x, h) => (x >= tope * 0.6 ? [`a la ${PARTES[h].toLowerCase()}`] : [])) : [];
      out.push({
        nombre: nombres[z], donde: parcial ? RUMBO((h.y - ns.m) / ns.sd, (h.x - eo.m) / eo.sd) : '', c, ids: ids.length || que === 'potencial' || que === 'tormenta' ? ids : [RIESGOS.find((r) => nivelEn(d, r, parte, k) >= c)!],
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
const PELIGRO: Record<RiesgoId, string> = { granizo: 'granizo', rafagas: 'ráfagas', supercelda: 'supercelda', lluvia: 'lluvia fuerte' };
/** Los peligros de una zona, sin valores: esos se explican aparte (como.ts). */
export const dichoZona = (z: Zona) => z.ids.map((i) => PELIGRO[i]).join(', ').replace(/, ([^,]*)$/, ' y $1');

/** El doble de casillas, con el borde redondeado (así las manchas no salen escalonadas al acercar). */
function fino(f: Float32Array): { f: Float32Array; w: number; h: number } {
  const { ni, nj } = CAJA, w = ni * 2 - 1, h = nj * 2 - 1, o = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = x >> 1, j = y >> 1, k = j * ni + i, dx = x & 1, dy = (y & 1) * ni;
      o[y * w + x] = (f[k] + f[k + dx] + f[k + dy] + f[k + dx + dy]) / 4;
    }
  return { f: o, w, h };
}
/** Redondea las esquinas de un anillo cerrado (Chaikin). */
function redondo(r: number[][]): number[][] {
  const o: number[][] = [];
  for (let i = 0; i < r.length - 1; i++) {
    const [a, b] = r[i], [c, d] = r[i + 1];
    o.push([a * 0.75 + c * 0.25, b * 0.75 + d * 0.25], [a * 0.25 + c * 0.75, b * 0.25 + d * 0.75]);
  }
  o.push(o[0]);
  return o;
}
/** Superficie de un anillo, en casillas del mapa. */
const casillas = (r: number[][]) => Math.abs(r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0)) / 8;
/** Los modelos no ven algo de una casilla: los puntitos y agujeritos de ese tamaño ensucian y no dicen nada. De «medio» para arriba no se saca. */
const MINIMO = 1.6;
/** Las manchas del mapa como polígonos: `c` 0 tormenta común, 1 a 6 nivel. Una adentro de la otra. */
export function manchas(d: Datos, que: Que, parte: number | null): GeoJSON.FeatureCollection {
  const p = CAJA.paso / 2, de = (f: Float32Array, vivo: (k: number) => number, cortes: readonly number[], c0: number): GeoJSON.Feature[] => {
    const { f: g, w, h } = fino(suave(f).map((x, k) => Math.max(x, vivo(k))));
    return contours().size([w, h]).thresholds([...cortes])(g as unknown as number[]).map((m, n) => ({
      type: 'Feature', properties: { c: c0 + n },
      geometry: { type: 'MultiPolygon', coordinates: m.coordinates.filter((pol) => c0 + n > 2 || casillas(pol[0]) >= MINIMO).map((pol) => pol.filter((r, i) => !i || casillas(r) >= MINIMO).map((r) => redondo(r).map(([x, y]) => [+(CAJA.oeste + (x - 0.5) * p).toFixed(3), +(CAJA.norte - (y - 0.5) * p).toFixed(3)]))) },
    }));
  };
  return { type: 'FeatureCollection', features: [...(que === 'potencial' || que === 'tormenta' ? [] : de(campoTormenta(d, parte), (k) => (d.v && (parte === null || d.v.partes.includes(parte)) ? d.v.g.tormenta[k] : 0), [1.5], 0)), ...de(campo(d, que, parte), (k) => vivoCasilla(d, que, parte, k), que === 'tormenta' ? [1.5, 2.5, 3.5] : [0.5, 1.5, 2.5, 3.5, 4.5, 5.5], que === 'tormenta' ? 7 : 1)] };
}
