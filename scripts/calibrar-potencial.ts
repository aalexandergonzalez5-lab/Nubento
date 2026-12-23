/**
 * De dónde salen MEZCLADA y MUY_SEVERA (shared/potencial.ts): compara, globo por globo, la cuenta con la CAPE de la capa
 * mezclada (la de los estudios) y con la más inestable (la que traen los mapas).
 *
 * node scripts/calibrar-potencial.ts <carpeta con los -data.txt de https://www.ncei.noaa.gov/pub/data/igra/data/data-y2d/>
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerIgra } from '../server/providers/sondeos/igra.ts';
import { cuentas } from '../shared/sondeo-calc.ts';
import { MEZCLADA, MUY_SEVERA, ROCIO_MIN_C, severa } from '../shared/potencial.ts';
import { SUP_SHEAR_MS } from '../shared/modelos.ts';

const dir = process.argv[2]!, medir = { severa: [0, 0, 0], muy: [0, 0, 0] };
let n = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.txt')))
  for (const s of leerIgra(readFileSync(join(dir, f), 'latin1'), 0)) {
    const c = cuentas(s.niveles), td = s.niveles[0]?.td, k = c.cort6;
    if (!c.mez || !c.mas || k === null || td == null) continue;
    n++;
    const real = severa(c.mez.cape, k) >= 1, est = td >= ROCIO_MIN_C && severa(c.mas.cape * MEZCLADA, k) >= 1, fuerte = k >= SUP_SHEAR_MS;
    for (const [q, a, b] of [['severa', real, est], ['muy', real && fuerte && c.mez.cape * k >= 20_000, est && fuerte && c.mas.cape * k >= MUY_SEVERA]] as const) medir[q][a && b ? 0 : b ? 1 : a ? 2 : 3]!++;
  }
for (const [q, [ok, mas, menos]] of Object.entries(medir)) console.log(`${q}: de ${n} globos, coinciden ${ok}, de más ${mas}, faltan ${menos}`);
