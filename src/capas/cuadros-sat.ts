/** La lista de imágenes del satélite que usan las capas de nubes, topes y tormentas, hasta donde llega la barra de tiempo. */
import type { SatFramesResponse } from '../../shared/satelite.ts';

/** `v` cambia con `min`: cada capa sabe así que tiene que volver a pedir la lista. */
export const historia = { min: 120, v: 0 };
export function ponerHistoria(minutos: number) {
  const min = minutos <= 120 ? 120 : minutos;
  if (min === historia.min) return;
  historia.min = min;
  historia.v++;
}

export async function pedirCuadros(vapor = false): Promise<SatFramesResponse> {
  const r = await fetch(`/api/satelite/cuadros?min=${historia.min}${vapor ? '&vapor=1' : ''}`);
  const j = (await r.json()) as SatFramesResponse;
  if (!j.frames?.length) throw new Error(j.status?.error ?? `el servidor respondió ${r.status}`);
  return j;
}
