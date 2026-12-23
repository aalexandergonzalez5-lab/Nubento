/** Baja una tesela con valores, lee los códigos y la devuelve pintada. null: ahí no hay nada. */
import { pintar, pintarFoto, pintarTemp, type Modo } from './pintar.ts';

function lienzo(w: number, h: number) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
}

export async function teselaPintada(url: string, lut: Uint8ClampedArray, modo: Modo, signal: AbortSignal): Promise<ImageBitmap | null> {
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
  // La lluvia trae abajo, si hay algo que no es lluvia, qué cae en cada punto: el doble de alta.
  const conTipo = (modo === 'suave' || modo === 'crudo') && h === 2 * w;
  const p = modo === 'temp' || modo === 'temp2' ? pintarTemp(cod, w, lut, modo === 'temp2') : modo === 'suave' || modo === 'crudo' ? pintar(conTipo ? cod.subarray(0, w * w) : cod, w, conTipo ? w : h, lut, modo === 'suave', conTipo ? cod.subarray(w * w) : null) : pintarFoto(cod, w, lut, modo);
  return createImageBitmap(new ImageData(p.data, p.w, p.h));
}
