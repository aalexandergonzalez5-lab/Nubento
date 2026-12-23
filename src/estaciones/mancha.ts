/**
 * Fondo de color entre estaciones: cada punto del mapa toma el promedio de las que tiene cerca, y pesa más la más cercana.
 * Es una estimación para ver el dibujo general: el número de cada estación es lo medido. Donde no hay estaciones cerca no
 * se pinta. Las de más de 1200 m no entran: en la cordillera el valor cambia en pocos kilómetros.
 */
import type { ImageSource, Map as MlMap } from 'maplibre-gl';
import type { Escala } from './ver.ts';

export interface PuntoMancha { lon: number; lat: number; v: number }
export const ALT_MAX = 1200;
const CAJA = { o: -76.5, e: -39, n: -18.5, s: -56 };
const W = 260, H = 380;
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const YN = merc(CAJA.n), YS = merc(CAJA.s);
const lonDe = (i: number) => CAJA.o + ((i + 0.5) / W) * (CAJA.e - CAJA.o);
const latDe = (j: number) => (Math.atan(Math.exp(YN + ((j + 0.5) / H) * (YS - YN))) * 360) / Math.PI - 90;

/** Valor y cobertura (0 a 1) en la grilla. `radio`: hasta dónde cuenta una estación (km). */
export function interpolar(ps: PuntoMancha[], radio: number): { v: Float32Array; a: Float32Array } {
  const v = new Float32Array(W * H), a = new Float32Array(W * H);
  // Por franjas de 2°: cada fila mira solo las que le quedan cerca.
  const dLat = radio / 111.2;
  const orden = [...ps].sort((p, q) => q.lat - p.lat);
  for (let j = 0; j < H; j++) {
    const lat = latDe(j), kx = 111.2 * Math.cos((lat * Math.PI) / 180), dLon = radio / kx;
    const cerca = orden.filter((p) => Math.abs(p.lat - lat) < dLat);
    if (!cerca.length) continue;
    const y2 = cerca.map((p) => ((p.lat - lat) * 111.2) ** 2);
    for (let i = 0; i < W; i++) {
      const lon = lonDe(i);
      let s = 0, w = 0, min = Infinity;
      for (let k = 0; k < cerca.length; k++) {
        const dx = cerca[k].lon - lon;
        if (dx > dLon || dx < -dLon) continue;
        const d = Math.sqrt((dx * kx) ** 2 + y2[k]);
        if (d >= radio) continue;
        if (d < min) min = d;
        // Shepard modificado; los 12 km evitan un «ojo» alrededor de cada estación.
        const q = ((1 - d / radio) ** 2) / (d * d + 144);
        s += q * cerca[k].v;
        w += q;
      }
      if (!w) continue;
      const c = j * W + i;
      v[c] = s / w;
      a[c] = Math.max(0, Math.min(1, (radio * 0.85 - min) / (radio * 0.35)));
    }
  }
  return { v, a };
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** Color de un valor: cada tramo de la escala pasa suave al siguiente. */
export function colorDe(esc: Escala): (v: number) => number[] {
  const cs = esc.map((e) => rgb(e[1]));
  // El color de un tramo vale en su centro.
  const xs = esc.map((e, i) => (i === esc.length - 1 ? e[0] : i === 0 ? esc[1]![0] : (e[0] + esc[i + 1]![0]) / 2));
  return (v) => {
    let i = xs.length - 1;
    while (i > 0 && v < xs[i]) i--;
    if (i === xs.length - 1 || v <= xs[0]) return cs[v <= xs[0] ? 0 : i];
    const f = (v - xs[i]) / (xs[i + 1] - xs[i] || 1);
    return cs[i].map((c, k) => c + f * (cs[i + 1][k] - c));
  };
}

const SRC = 'nb-est-mancha';
let ultima = '';
let imagen: ImageData | null = null;

/** Pone o saca el fondo. `clave` cambia con el dato o con la vista: si es la misma no se recalcula. */
export function ponerMancha(map: MlMap, clave: string | null, datos: () => { ps: PuntoMancha[]; escala: Escala; radio: number }, beforeId: string | undefined) {
  const hay = map.getLayer(SRC);
  if (!clave) {
    if (hay) map.setLayoutProperty(SRC, 'visibility', 'none');
    return;
  }
  const nueva = clave !== ultima;
  if (nueva) {
    const { ps, escala, radio } = datos();
    const { v, a } = interpolar(ps, radio), color = colorDe(escala);
    const im = new ImageData(W, H);
    for (let k = 0; k < W * H; k++) {
      if (!a[k]) continue;
      const c = color(v[k]);
      im.data.set([c[0], c[1], c[2], a[k] * 255], k * 4);
    }
    imagen = im;
    ultima = clave;
  }
  const src = map.getSource(SRC) as ImageSource | undefined;
  if (!src) {
    map.addSource(SRC, { type: 'image', coordinates: [[CAJA.o, CAJA.n], [CAJA.e, CAJA.n], [CAJA.e, CAJA.s], [CAJA.o, CAJA.s]] });
    map.addLayer({ id: SRC, type: 'raster', source: SRC, paint: { 'raster-opacity': 0.78, 'raster-fade-duration': 0 } }, beforeId);
  }
  // La imagen va directo, sin pasar por una dirección: el color cambia junto con los números.
  if ((nueva || !src) && imagen) (map.getSource(SRC) as ImageSource).updateImage({ image: imagen });
  map.setLayoutProperty(SRC, 'visibility', 'visible');
}
