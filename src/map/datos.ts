import type { Map as MlMap } from 'maplibre-gl';

const ultimo = new WeakMap<object, string>();

/** Cambia los datos de una fuente solo si son otros: cada cambio hace rearmar y redibujar esas capas. */
export function ponerDatos(map: MlMap, fuente: string, datos: unknown) {
  const s = map.getSource(fuente) as { setData(d: unknown): void } | undefined;
  if (!s) return;
  const k = JSON.stringify(datos);
  if (ultimo.get(s) === k) return;
  ultimo.set(s, k);
  s.setData(datos);
}
