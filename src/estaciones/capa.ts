/** Estaciones en el mapa: solo el número medido, sin colores, para que se vea lo de abajo. Con el viento, una flechita señala hacia dónde va. */
import type { GeoJSONSource, Map as MlMap, PointLike } from 'maplibre-gl';
import { VIEJA_MS, type EstacionMeteo } from '../../shared/estaciones.ts';
import { corto, type Vista } from './ver.ts';

const SRC = 'nb-est';
const CAPA = 'nb-est';

const FLECHA = 'nb-est-flecha';
/** La flechita, a 3x y corrida del centro: al girarla da la vuelta alrededor del número. */
function flecha(): ImageData {
  const n = 132, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!, m = n / 2;
  g.beginPath();
  g.moveTo(m, 6);
  g.lineTo(m + 12, 30);
  g.lineTo(m, 24);
  g.lineTo(m - 12, 30);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 8;
  g.strokeStyle = '#0f172a';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fill();
  return g.getImageData(0, 0, n, n);
}

export function ponerEstaciones(map: MlMap, es: EstacionMeteo[] | null, vista: Vista) {
  const src = map.getSource(SRC) as GeoJSONSource | undefined;
  if (!es && !src) return;
  const now = Date.now();
  // Al cambiar el mapa base se pierden las imágenes: se repone acá.
  if (!map.hasImage(FLECHA)) map.addImage(FLECHA, flecha(), { pixelRatio: 3 });
  const data = {
    type: 'FeatureCollection' as const,
    features: (es ?? [])
      // Las que no tienen ese dato no se dibujan.
      .map((e) => ({ e, x: vista.de(e) }))
      .filter((p): p is { e: EstacionMeteo; x: { v: number; t: number } } => p.x !== null)
      .map(({ e, x: { v } }) => {
        const punta = !!vista.punta && e.dir !== null && !!e.viento;
        return {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [e.lon, e.lat] },
          properties: {
            id: e.id,
            icono: punta ? FLECHA : '',
            giro: punta ? (e.dir! + 180) % 360 : 0,
            tx: `${corto(v, vista)}${vista.un === '°C' ? '°' : ''}`,
            op: !vista.periodo && now - Date.parse(e.t) > VIEJA_MS ? 0.5 : 1,
            // Si se pisan gana el valor más extremo (ráfagas, lluvia…). En lo demás, las que tienen dato nuevo.
            o: vista.gana === 0 ? -Math.abs(v) : vista.gana ? -v * vista.gana : (e.red === 'INA' ? 1 : 0) + (now - Date.parse(e.t) > VIEJA_MS ? 2 : 0),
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
      'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 7, 15],
      'text-padding': 3,
      'symbol-sort-key': ['get', 'o'],
    },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f172a', 'text-halo-width': 1.6, 'icon-opacity': ['get', 'op'], 'text-opacity': ['get', 'op'] },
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
