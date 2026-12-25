/** Genera public/licencias.txt: las licencias completas de los programas de otros que usa Nubento. Uso: npm run licencias */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const raiz = new URL('../', import.meta.url);
const lock = JSON.parse(readFileSync(new URL('package-lock.json', raiz), 'utf8')).packages;
const EXTRA = { 'astronomy-engine': 'docs/licencias/astronomy-engine-MIT.txt' };
const out = [];
for (const [k, p] of Object.entries(lock)) {
  if (!k.startsWith('node_modules/') || p.dev || p.optional || p.devOptional) continue;
  const nombre = k.split('node_modules/').pop(), dir = new URL(`${k}/`, raiz);
  if (!existsSync(dir)) throw new Error(`Falta ${k}: correr npm ci`);
  const f = readdirSync(dir).find((x) => /^licen[cs]e/i.test(x));
  const url = f ? new URL(f, dir) : EXTRA[nombre] && new URL(EXTRA[nombre], raiz);
  out.push(`${nombre} ${p.version} (${p.license ?? 'ver texto'})\nhttps://www.npmjs.com/package/${nombre}\n\n${url ? readFileSync(url, 'utf8').trim() : 'El paquete no trae el texto; la licencia es la de arriba.'}`);
}
out.push(`libaec, adaptado en server/providers/gfs/aec.ts (BSD-2-Clause)\nhttps://github.com/MathisRosenhauer/libaec\n\n${readFileSync(new URL('docs/licencias/libaec-BSD-2.txt', raiz), 'utf8').trim()}`);
writeFileSync(new URL('public/licencias.txt', raiz), `Programas y letra de otros autores que usa Nubento, con su licencia.\n\n${out.join(`\n\n${'='.repeat(72)}\n\n`)}\n`);
console.log(out.length, 'licencias');
