/** Baja una tesela de lluvia (shared/lluvia.ts), lee los códigos y la devuelve pintada. null: ahí no llueve. */
import { pintar } from './pintar.ts';

function lienzo(w: number, h: number) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
}

export async function teselaPintada(url: string, lut: Uint8ClampedArray, suave: boolean, signal: AbortSignal): Promise<ImageBitmap | null> {
  const r = await fetch(url, { signal });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`el servidor respondió ${r.status}`);
  // Los grises son códigos: el navegador no los tiene que corregir como si fueran colores de una foto.
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const g = lienzo(bmp.width, bmp.height);
  g.drawImage(bmp, 0, 0);
  const { data, width: w, height: h } = g.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  const cod = new Uint8Array(w * h);
  for (let i = 0; i < cod.length; i++) cod[i] = data[i * 4];
  const p = pintar(cod, w, h, lut, suave);
  return createImageBitmap(new ImageData(p.data, p.w, p.h));
}
