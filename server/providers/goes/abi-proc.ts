/**
 * Proceso aparte para las imágenes del ABI. Las baja al disco, las lee y devuelve la grilla de Argentina.
 *
 * Leer una imagen visible lleva ~1 s de CPU y ~150 MB de memoria (Node + h5wasm, que no devuelve la memoria). En el servidor
 * chico (0,1 CPU, 512 MB) eso, en el proceso principal, trababa todo lo demás. Acá corre con prioridad baja y se cierra
 * solo cuando no tiene trabajo, liberando toda la memoria.
 */
import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { derecho } from '../../../shared/paralaje.ts';
import { aBytes, leerFuegos } from './fuegos.ts';
import { parseC01, parseC13, parseAlto, parseDsi, parseEspesor, parseVientos } from './abi.ts';

interface Job {
  id: number;
  band: 'C01' | 'C09' | 'C13' | 'DSI' | 'DMW' | 'ACHA' | 'COD' | 'FDC';
  url: string;
  t: number;
}

const IDLE_MS = 60_000;
/** Pasado esto después de un archivo, el proceso se cierra (ver abajo). */
const MAX_RSS = 160 * 1024 * 1024;
const UA = 'Nubento/0.1 (visor de nubes; caché propia, pocos pedidos)';

/** Baja el archivo directo al disco (no entero a la memoria: el visible pesa ~74 MB). */
async function download(url: string, path: string) {
  const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(120_000) });
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
  await pipeline(Readable.fromWeb(r.body as ReadableStream), createWriteStream(path));
}
let idle: ReturnType<typeof setTimeout> | null = null;
let queue = Promise.resolve();

const armIdle = () => {
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => process.exit(0), IDLE_MS);
};
armIdle();

let closing = false;
/** ¿Quedó grande? Antes se suelta lo del archivo leído, para medir lo que de verdad sigue ocupado. */
const big = () => {
  (globalThis as { gc?: () => void }).gc?.();
  return (closing = process.memoryUsage().rss > MAX_RSS);
};
const reply = (m: object) => new Promise<void>((ok) => process.send!(m, () => ok()));

process.on('message', (job: Job) => {
  if (idle) clearTimeout(idle);
  queue = queue.then(async () => {
    const path = join(tmpdir(), `nubento-abi-dl-${process.pid}-${job.id}.nc`);
    try {
      await download(job.url, path);
      const data = job.band === 'C01' ? await parseC01(path, job.t) : job.band === 'FDC' ? aBytes(await leerFuegos(path)) : job.band === 'DMW' ? await parseVientos(path) : job.band === 'DSI' ? await parseDsi(path) : job.band === 'ACHA' ? await parseAlto(path) : job.band === 'COD' ? await parseEspesor(path) : job.band === 'C13' ? derecho(await parseC13(path)) : await parseC13(path);
      await reply({ id: job.id, data, closing: big() });
    } catch (e) {
      await reply({ id: job.id, error: (e as Error).message || String(e), closing: big() });
    } finally {
      await unlink(path).catch(() => undefined);
    }
    // La memoria que ya agarró el proceso no vuelve al sistema aunque se libere: si quedó grande (pasa con el
    // visible), se cierra ya (ya avisó con `closing`) y el servidor abre otro con el próximo archivo.
    if (closing) process.exit(0);
    armIdle();
  });
});
process.on('disconnect', () => process.exit(0));
