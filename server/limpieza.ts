/**
 * Red de seguridad del disco: la historia (nubes, tormentas, rayos y lluvia) dura 24 h. Cada proveedor ya borra lo suyo;
 * esto saca lo que se les haya escapado, como un archivo a medio escribir por un corte. Solo toca nombres que escribe Nubento.
 */
import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const HORA = 3_600_000;
/** 24 h y un margen: la barra de tiempo llega hasta las 24 h justas. */
export const GUARDA_MS = 26 * HORA;
const NUESTRO = /^(\d{11}-\d{13}\.(ir|calc)|\d{6}\.(ray|meg)|\d{12}\.bin)(\.tmp)?$/;

export async function limpiar(carpetas: string[], ahora = Date.now()): Promise<number> {
  let n = 0;
  for (const d of carpetas)
    for (const f of await readdir(d).catch(() => [] as string[])) {
      if (!NUESTRO.test(f)) continue;
      const ruta = join(d, f), s = await stat(ruta).catch(() => null);
      // Un .tmp de más de una hora es de una escritura que se cortó.
      if (!s?.isFile() || ahora - s.mtimeMs <= (f.endsWith('.tmp') ? HORA : GUARDA_MS)) continue;
      if (await unlink(ruta).then(() => true, () => false)) n++;
    }
  return n;
}

export function limpiarSiempre(carpetas: string[]) {
  const ya = () => void limpiar(carpetas).then((n) => n && console.log(`limpieza: ${n} archivos de más de 24 h`));
  ya();
  setInterval(ya, HORA).unref();
}
