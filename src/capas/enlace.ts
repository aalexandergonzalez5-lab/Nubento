/** El link que abre Nubento en un lugar con lo mismo a la vista. Aparte de captura.ts: al arrancar solo hace falta esto. */
import type { Map as MlMap } from 'maplibre-gl';

/** Link que abre Nubento en este lugar, zoom y producto. */
export function shareLink(map: MlMap, product: string): string {
  const c = map.getCenter();
  return `${location.origin}/#r=${c.lat.toFixed(3)},${c.lng.toFixed(3)},${map.getZoom().toFixed(1)},${product}`;
}

export function parseLink(hash: string): { lat: number; lng: number; zoom: number; product: string } | null {
  const m = /^#r=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?),([\w-]+)$/.exec(hash);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  const zoom = Number(m[3]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || zoom > 16) return null;
  return { lat, lng, zoom, product: m[4]! };
}
