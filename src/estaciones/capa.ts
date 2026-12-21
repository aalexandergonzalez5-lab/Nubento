/** Estaciones en el mapa: un círculo con la temperatura; la punta señala hacia dónde va el viento. */
import type { GeoJSONSource, Map as MlMap, PointLike } from 'maplibre-gl';
import { VIEJA_MS, esOficial, type EstacionMeteo } from '../../shared/estaciones.ts';

const SRC = 'nb-est';
const CAPA = 'nb-est';

/** Color por temperatura (°C, desde) y si el número va en blanco. */
export const TEMPS: [number, string, boolean][] = [
  [-99, '#5b21b6', true],
  [-10, '#1e40af', true],
  [0, '#2563eb', true],
  [5, '#0284c7', true],
  [10, '#67e8f9', false],
  [15, '#86efac', false],
  [20, '#d9f99d', false],
  [25, '#fde047', false],
  [30, '#fb923c', false],
  [35, '#dc2626', true],
  [40, '#86198f', true],
];
export const banda = (t: number) => {
  let i = TEMPS.length - 1;
  while (i > 0 && t < TEMPS[i][0]) i--;
  return i;
};

/** Dibuja el símbolo a 3x: círculo y, si hay viento, la punta hacia arriba (se gira al dibujarlo). */
function simbolo(color: string, punta: boolean, particular: boolean): ImageData {
  const n = 132;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const m = n / 2;
  const r = particular ? 31 : 38;
  g.beginPath();
  if (punta) {
    g.moveTo(m, m - r - 22);
    g.lineTo(m + 15, m - r + 6);
    g.arc(m, m, r, -1.17, Math.PI + 1.17);
    g.closePath();
  } else g.arc(m, m, r, 0, Math.PI * 2);
  g.lineJoin = 'round';
  g.lineWidth = particular ? 9 : 12;
  g.strokeStyle = particular ? '#334155' : '#ffffff';
  g.stroke();
  g.fillStyle = color;
  g.fill();
  return g.getImageData(0, 0, n, n);
}

export function ponerEstaciones(map: MlMap, es: EstacionMeteo[] | null) {
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (!es && !src) return;
  const now = Date.now();
  const data = {
    type: 'FeatureCollection' as const,
    features: (es ?? [])
      // Sin temperatura no hay número para mostrar: esas (pocas) no se dibujan.
      .filter((e) => e.temp !== null)
      .map((e) => {
        const b = banda(e.temp!);
        const punta = e.dir !== null && !!e.viento;
        const icono = `nb-est-${b}-${punta ? 1 : 0}-${esOficial(e) ? 0 : 1}`;
        // Al cambiar el mapa base se pierden las imágenes: se reponen acá.
        if (!map.hasImage(icono)) map.addImage(icono, simbolo(TEMPS[b][1], punta, !esOficial(e)), { pixelRatio: 3 });
        return {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [e.lon, e.lat] },
          properties: {
            id: e.id,
            icono,
            giro: punta ? (e.dir! + 180) % 360 : 0,
            tx: String(Math.round(e.temp!)).replace('-', '−'),
            c: TEMPS[b][2] ? '#ffffff' : '#0f172a',
            op: now - Date.parse(e.t) > VIEJA_MS ? 0.55 : 1,
            // Si se pisan ganan las oficiales y, entre ellas, las que tienen dato nuevo.
            o: (esOficial(e) ? (e.red === 'INA' ? 1 : 0) : 4) + (now - Date.parse(e.t) > VIEJA_MS ? 2 : 0),
          },
        };
      }),
  };
  if (src) {
    src.setData(data);
    return;
  }
  map.addSource(SRC, { type: 'geojson', data });
  map.addLayer({
    id: CAPA,
    type: 'symbol',
    source: SRC,
    layout: {
      'icon-image': ['get', 'icono'],
      'icon-rotate': ['get', 'giro'],
      'icon-rotation-alignment': 'viewport',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.72, 7, 1],
      'icon-padding': 0,
      'text-field': ['get', 'tx'],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9.5, 7, 13],
      'text-padding': 0,
      'symbol-sort-key': ['get', 'o'],
    },
    paint: { 'text-color': ['get', 'c'], 'icon-opacity': ['get', 'op'], 'text-opacity': ['get', 'op'] },
  });
}

/** Estación tocada (con margen para el dedo), o null. */
export function estacionEn(map: MlMap, p: { x: number; y: number }): string | null {
  if (!map.getLayer(CAPA)) return null;
  const box: [PointLike, PointLike] = [[p.x - 6, p.y - 6], [p.x + 6, p.y + 6]];
  let best: { id: string; d: number } | null = null;
  for (const f of map.queryRenderedFeatures(box, { layers: [CAPA] })) {
    const q = map.project((f.geometry as unknown as { coordinates: [number, number] }).coordinates);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < 24 && (!best || d < best.d)) best = { id: String(f.properties.id), d };
  }
  return best?.id ?? null;
}
