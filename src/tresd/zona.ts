/** Qué paisaje va con un lugar: ciudad con edificios, barrio, playa, campo, sierras o árido. Sale del mapa de OpenStreetMap (cuadro de ~2 km). */
import type { VectorTile, VectorTileFeature } from '@mapbox/vector-tile';
import { fondoDe, type Fondo } from './fondos.ts';

const Z = 14, INDICE = 'https://tiles.openfreemap.org/planet';
/** Cuadro del mapa y lugar dentro de él (0 a 1). */
export function cuadro(lon: number, lat: number) {
  const n = 2 ** Z, X = ((lon + 180) / 360) * n, Y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  return { x: Math.floor(X), y: Math.floor(Y), px: X - Math.floor(X), py: Y - Math.floor(Y) };
}

export interface Rasgos { altos: number; lugares: number; calles: number; urbano: boolean; mar: boolean }
/** Criterio de Nubento. `altos`: cuántas alturas distintas de 18 m o más hay (el mapa junta los edificios iguales); si faltan alturas, una zona con muchísimos lugares anotados también es centro. */
export function clase(r: Rasgos, lon: number, lat: number): Fondo {
  if (r.urbano || r.calles >= 100) return r.altos >= 10 || (r.lugares >= 2000 && r.altos >= 4) ? 'ciudad' : 'barrio';
  return r.mar ? 'playa' : fondoDe(lon, lat);
}

const URBANO = new Set(['residential', 'suburb', 'quarter', 'neighbourhood', 'commercial', 'retail', 'industrial']);
/** Si el punto cae adentro del polígono (con sus huecos). */
function adentro(f: VectorTileFeature, px: number, py: number): boolean {
  let si = false;
  const x = px * f.extent, y = py * f.extent;
  for (const g of f.loadGeometry()) for (let i = 0, j = g.length - 1; i < g.length; j = i++) if (g[i].y > y !== g[j].y > y && x < ((g[j].x - g[i].x) * (y - g[i].y)) / (g[j].y - g[i].y) + g[i].x) si = !si;
  return si;
}
export function rasgos(t: VectorTile, px: number, py: number): Rasgos {
  const c = t.layers, todos = (k: string) => Array.from({ length: c[k]?.length ?? 0 }, (_, i) => c[k].feature(i));
  return {
    altos: todos('building').filter((f) => Number(f.properties.render_height) >= 18).length,
    lugares: c.poi?.length ?? 0,
    calles: c.transportation?.length ?? 0,
    urbano: todos('landuse').some((f) => URBANO.has(String(f.properties.class)) && adentro(f, px, py)),
    mar: todos('water').some((f) => f.properties.class === 'ocean'),
  };
}

let indice: Promise<string> | null = null;
const vistos = new Map<string, Promise<Fondo>>();
async function traer(lon: number, lat: number): Promise<Fondo> {
  indice ??= fetch(INDICE).then(async (r) => {
    const u = ((await r.json()) as { tiles: string[] }).tiles[0];
    if (!u.startsWith('https://tiles.openfreemap.org/')) throw new Error('índice inesperado');
    return u;
  });
  indice.catch(() => { indice = null; });
  const { x, y, px, py } = cuadro(lon, lat), u = (await indice).replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y));
  const [{ VectorTile: V }, { PbfReader }, b] = await Promise.all([import('@mapbox/vector-tile'), import('pbf'), fetch(u, { signal: AbortSignal.timeout(9000) }).then((r) => { if (!r.ok) throw new Error('sin mapa'); return r.arrayBuffer(); })]);
  return clase(rasgos(new V(new PbfReader(new Uint8Array(b))), px, py), lon, lat);
}
/** Cada ~500 m, para no repetir cuentas al moverse. */
export const claveZona = (lon: number, lat: number) => { const { x, y, px, py } = cuadro(lon, lat); return `${x},${y},${Math.floor(px * 4)},${Math.floor(py * 4)}`; };
export function zonaDe(lon: number, lat: number): Promise<Fondo> {
  const k = claveZona(lon, lat);
  let p = vistos.get(k);
  if (!p) {
    vistos.set(k, (p = traer(lon, lat).catch(() => { vistos.delete(k); return fondoDe(lon, lat); })));
  }
  return p;
}
