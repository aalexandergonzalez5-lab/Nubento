/**
 * ¿A cuántos km está una persona del agua? Los avisos de crecida son para quien vive cerca de la orilla, no para toda
 * la ciudad. Se usa el mapa abierto de OpenFreeMap (datos de OpenStreetMap), el mismo que se ve en la web: ríos anchos
 * y costa (capa "water") y el cauce de los ríos (capa "waterway", clase "river"; sin arroyos ni canales).
 * Al servidor de mapas solo se le pide el cuadrado de ~17 km que contiene el punto, nunca la ubicación.
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const INDICE = 'https://tiles.openfreemap.org/planet';
const Z = 11;
/** Más allá de esto no se busca. */
const RADIO_KM = 5;
const N = 2 ** Z;

const aTesela = (lon: number, lat: number): [number, number] => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N];
};

/** Distancia del origen al segmento a-b. */
function alSegmento(ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Km del punto (en teselas de z11) al agua de una tesela; Infinity si no hay. */
export function aguaEnTesela(buf: Uint8Array, tx: number, ty: number, px: number, py: number, lat: number): number {
  const vt = new VectorTile(new PbfReader(buf));
  const kmTesela = (40075 * Math.cos((lat * Math.PI) / 180)) / N;
  let best = Infinity;
  for (const [capa, clases] of [['water', ['river', 'ocean']], ['waterway', ['river']]] as const) {
    const l = vt.layers[capa];
    if (!l) continue;
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i);
      if (!(clases as readonly string[]).includes(String(f.properties.class)) || f.properties.brunnel === 'tunnel') continue;
      const rings = f.loadGeometry().map((r) => r.map((p) => [(tx + p.x / f.extent - px) * kmTesela, (ty + p.y / f.extent - py) * kmTesela] as const));
      let dentro = false;
      for (const r of rings)
        for (let k = 1; k < r.length; k++) {
          const [ax, ay] = r[k - 1], [bx, by] = r[k];
          best = Math.min(best, alSegmento(ax, ay, bx, by));
          if (capa === 'water' && ay > 0 !== by > 0 && 0 < ((bx - ax) * -ay) / (by - ay) + ax) dentro = !dentro;
        }
      if (dentro) return 0;
    }
  }
  return best;
}

export type Bajar = (url: string) => Promise<Uint8Array>;
const bajar: Bajar = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': 'Nubento/0.1 (distancia al rio; cache propia, pocos pedidos)' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${new URL(url).hostname}`);
  return new Uint8Array(await r.arrayBuffer());
};

export class Orilla {
  private get: Bajar;
  private plantilla: Promise<string> | null = null;
  private cache = new Map<string, Promise<number>>();
  constructor(get: Bajar = bajar) {
    this.get = get;
  }

  /** Km a la orilla más cercana (Infinity: más de 5 km). Falla si no se pudo bajar el mapa. */
  km(lon: number, lat: number): Promise<number> {
    const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.calcular(lon, lat);
      p.catch(() => this.cache.delete(key));
      if (this.cache.size > 5000) this.cache.clear();
      this.cache.set(key, p);
    }
    return p;
  }

  private async calcular(lon: number, lat: number): Promise<number> {
    this.plantilla ??= this.get(INDICE).then((b) => {
      const t = (JSON.parse(Buffer.from(b).toString('utf8')) as { tiles: string[] }).tiles[0];
      if (!t.startsWith('https://tiles.openfreemap.org/')) throw new Error('Índice de mapas inesperado');
      return t;
    });
    this.plantilla.catch(() => (this.plantilla = null));
    const tpl = await this.plantilla;
    const [px, py] = aTesela(lon, lat);
    const r = RADIO_KM / ((40075 * Math.cos((lat * Math.PI) / 180)) / N);
    let best = Infinity;
    for (let x = Math.floor(px - r); x <= Math.floor(px + r); x++)
      for (let y = Math.floor(py - r); y <= Math.floor(py + r); y++) {
        const buf = await this.get(tpl.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y))).catch((e) => {
          this.plantilla = null; // la dirección del mapa cambia con cada edición
          throw e;
        });
        if (buf.length) best = Math.min(best, aguaEnTesela(buf, x, y, px, py, lat));
      }
    return best <= RADIO_KM ? best : Infinity;
  }
}
