/**
 * Proceso aparte para las imágenes del ABI. Las baja al disco, las lee y devuelve la grilla de Argentina.
 *
 * Leer una imagen visible lleva ~1 s de CPU y ~300 MB de memoria (h5wasm no devuelve la memoria). En el servidor
 * chico (0,1 CPU, 512 MB) eso, en el proceso principal, trababa el radar. Acá corre con prioridad baja y se cierra
 * solo cuando no tiene trabajo, liberando toda la memoria.
 */
import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { parseC01, parseC13, parseDsi } from './abi.ts';

interface Job {
  id: number;
  band: 'C01' | 'C09' | 'C13' | 'DSI';
  url: string;
  t: number;
}

const IDLE_MS = 60_000;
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

process.on('message', (job: Job) => {
  if (idle) clearTimeout(idle);
  queue = queue.then(async () => {
    const path = join(tmpdir(), `nubento-abi-dl-${process.pid}-${job.id}.nc`);
    try {
      await download(job.url, path);
      const data = job.band === 'C01' ? await parseC01(path, job.t) : job.band === 'DSI' ? await parseDsi(path) : await parseC13(path);
      process.send!({ id: job.id, data });
    } catch (e) {
      process.send!({ id: job.id, error: (e as Error).message || String(e) });
    } finally {
      await unlink(path).catch(() => undefined);
    }
    armIdle();
  });
});
process.on('disconnect', () => process.exit(0));
