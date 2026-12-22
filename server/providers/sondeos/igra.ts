/** Lee el archivo de sondeos de IGRA 2.2 (NOAA/NCEI): texto de columnas fijas, con control de calidad y 1 o 2 días de demora. */
import { inflateRawSync } from 'node:zlib';
import type { Nivel, Sondeo } from '../../../shared/sondeos.ts';

/** El único archivo de un .zip chico (sin zip64). */
export function abrirZip(b: Buffer, max = 80_000_000): string {
  const fin = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (fin < 0) throw new Error('no es un zip');
  const c = b.readUInt32LE(fin + 16);
  if (b.readUInt32LE(c) !== 0x02014b50) throw new Error('zip roto');
  const met = b.readUInt16LE(c + 10), largo = b.readUInt32LE(c + 20), loc = b.readUInt32LE(c + 42);
  const ini = loc + 30 + b.readUInt16LE(loc + 26) + b.readUInt16LE(loc + 28), datos = b.subarray(ini, ini + largo);
  return (met === 0 ? datos : inflateRawSync(datos, { maxOutputLength: max })).toString('latin1');
}
const num = (l: string, a: number, b: number) => {
  const n = Number(l.slice(a, b));
  return !l.slice(a, b).trim() || n <= -8888 ? null : n;
};

export function leerIgra(texto: string, desde: number): Sondeo[] {
  const out: Sondeo[] = [];
  let act: Sondeo | null = null;
  // Va de más viejo a más nuevo: se arranca cerca del final.
  const a = new Date(desde);
  const i0 = texto.indexOf(`${a.getUTCFullYear()} ${String(a.getUTCMonth() + 1).padStart(2, '0')} `);
  for (const l of texto.slice(i0 < 0 ? 0 : texto.lastIndexOf('#', i0)).split('\n')) {
    if (l[0] === '#') {
      const [, y, mo, d, h, rel] = l.trim().split(/\s+/).map(Number);
      const t = h < 24 ? Date.UTC(y, mo - 1, d, h) : NaN;
      act = t >= desde ? { t: new Date(t).toISOString(), largada: null, fuente: 'IGRA', niveles: [] } : null;
      if (!act) continue;
      if (rel < 2400) {
        let s = Date.UTC(y, mo - 1, d, Math.floor(rel / 100), rel % 100);
        if (s - t > 12 * 3600_000) s -= 24 * 3600_000;
        act.largada = new Date(s).toISOString();
      }
      out.push(act);
    } else if (act) {
      const p = num(l, 9, 15), t = num(l, 22, 27), dd = num(l, 34, 39), dir = num(l, 40, 45), v = num(l, 46, 51);
      if (p === null || p < 10_000) continue;
      const n: Nivel = { p: Math.round(p / 10) / 10, t: t === null ? null : t / 10, td: t === null || dd === null ? null : (t - dd) / 10, dir: dir === null || v === null ? null : dir % 360, v: dir === null || v === null ? null : v / 10 };
      if (n.t !== null || n.dir !== null) act.niveles.push(n);
    }
  }
  return out;
}
