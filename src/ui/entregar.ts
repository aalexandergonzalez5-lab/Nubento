import { uso } from '../estadisticas.ts';
/** Compartir un archivo (celular) o descargarlo. */
export function sePuedeCompartir(blob: Blob, nombre: string): boolean {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  return !!nav.canShare?.({ files: [new File([blob], nombre, { type: blob.type })] });
}
/** Hay que llamarla justo en el toque: los navegadores no dejan compartir más tarde. */
export async function compartir(blob: Blob, nombre: string) {
  uso('descargas');
  try {
    await navigator.share({ files: [new File([blob], nombre, { type: blob.type })], title: 'Nubento' });
  } catch (e) {
    if ((e as Error).name !== 'AbortError') descargar(blob, nombre);
  }
}
export function descargar(blob: Blob, nombre: string) {
  uso('descargas');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
/** En el celular abre el menú de compartir; en la compu descarga. */
export async function deliver(blob: Blob, nombre: string) {
  if (matchMedia('(pointer: coarse)').matches && sePuedeCompartir(blob, nombre)) await compartir(blob, nombre);
  else descargar(blob, nombre);
}
