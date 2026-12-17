/**
 * Precomprime dist/ después del build: deja al lado de cada archivo de texto un .br y un .gz.
 * Así el servidor (server/index.ts) no gasta CPU comprimiendo al arrancar, que en hostings
 * gratis con CPU chica (Render: 0,1 CPU) haría esperar ~25 s al primer visitante.
 * Uso: node scripts/precomprimir.ts   (lo corre `npm run build`)
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { brotliCompress, gzip, constants as zc } from 'node:zlib';
import { promisify } from 'node:util';
import { extname, join, resolve } from 'node:path';

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);
const DIST = resolve(import.meta.dirname, '../dist');
const TEXTO = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);

async function* archivos(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* archivos(p);
    else if (TEXTO.has(extname(e.name))) yield p;
  }
}

let n = 0;
let antes = 0;
let despues = 0;
for await (const f of archivos(DIST)) {
  const d = await readFile(f);
  if (d.length < 1024) continue;
  const [b, g] = await Promise.all([brotli(d, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }), gz(d, { level: 9 })]);
  await Promise.all([writeFile(`${f}.br`, b), writeFile(`${f}.gz`, g)]);
  n++;
  antes += d.length;
  despues += b.length;
}
console.log(`precomprimir: ${n} archivos, ${(antes / 1024).toFixed(0)} KB → ${(despues / 1024).toFixed(0)} KB (brotli)`);
