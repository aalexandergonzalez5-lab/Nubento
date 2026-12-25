/**
 * Genera server/data/vecinas.json: las localidades de Chile, Uruguay, Paraguay y el sur de Brasil (Paraná, Santa Catarina y Rio Grande
 * do Sul). Datos: GeoNames (geonames.org), CC BY 4.0.
 * Uso: bajar y descomprimir CL, UY, PY, BR (.txt) y admin2Codes.txt de https://download.geonames.org/export/dump/ en una carpeta, y
 *   node scripts/build-vecinas.mjs <carpeta>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const REGIONES = {
  CL: { '01': 'Valparaíso', '02': 'Aysén', '03': 'Antofagasta', '04': 'La Araucanía', '05': 'Atacama', '06': 'Biobío', '07': 'Coquimbo', '08': "O'Higgins", 10: 'Magallanes', 11: 'Maule', 12: 'Región Metropolitana', 14: 'Los Lagos', 15: 'Tarapacá', 16: 'Arica y Parinacota', 17: 'Los Ríos', 18: 'Ñuble' },
  UY: { '01': 'Artigas', '02': 'Canelones', '03': 'Cerro Largo', '04': 'Colonia', '05': 'Durazno', '06': 'Flores', '07': 'Florida', '08': 'Lavalleja', '09': 'Maldonado', 10: 'Montevideo', 11: 'Paysandú', 12: 'Río Negro', 13: 'Rivera', 14: 'Rocha', 15: 'Salto', 16: 'San José', 17: 'Soriano', 18: 'Tacuarembó', 19: 'Treinta y Tres' },
  PY: { '01': 'Alto Paraná', '02': 'Amambay', '04': 'Caaguazú', '05': 'Caazapá', '06': 'Central', '07': 'Concepción', '08': 'Cordillera', 10: 'Guairá', 11: 'Itapúa', 12: 'Misiones', 13: 'Ñeembucú', 15: 'Paraguarí', 16: 'Presidente Hayes', 17: 'San Pedro', 19: 'Canindeyú', 22: 'Asunción', 23: 'Alto Paraguay', 24: 'Boquerón' },
  BR: { 18: 'Paraná', 23: 'Rio Grande do Sul', 26: 'Santa Catarina' },
};
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const dep = new Map(readFileSync(join(dir, 'admin2Codes.txt'), 'utf8').split('\n').map((l) => l.split('\t')).map((r) => [r[0], (r[1] ?? '').replace(/^Provincia (de |del )?| (District|Department|Municipality)$|^Municipio \w+$/g, '')]));
const nivel = (hab) => (hab >= 100_000 ? 3 : hab >= 15_000 ? 2 : hab >= 1_000 ? 1 : 0);
const grupos = new Map();
let n = 0;
for (const [pais, regs] of Object.entries(REGIONES)) {
  const vistas = new Map();
  const filas = readFileSync(join(dir, `${pais}.txt`), 'utf8').split('\n').map((l) => l.split('\t'))
    // Sin lo abandonado ni las islas del Pacífico.
    .filter((r) => r[6] === 'P' && !['PPLQ', 'PPLH', 'PPLW', 'PPLCH'].includes(r[7]) && regs[r[10]] && +r[5] > -76)
    .sort((a, b) => +b[14] - +a[14] || /^PPL[AC]/.test(b[7]) - /^PPL[AC]/.test(a[7]));
  for (const r of filas) {
    const [nombre, lat, lon] = [r[1].trim(), +r[4], +r[5]], q = norm(nombre), ya = vistas.get(q) ?? [];
    // La misma cargada dos veces.
    if (ya.some((p) => Math.hypot(p[0] - lat, (p[1] - lon) * 0.85) < 0.05)) continue;
    ya.push([lat, lon]); vistas.set(q, ya);
    const k = `${pais}|${regs[r[10]]}|${dep.get(`${pais}.${r[10]}.${r[11]}`) ?? ''}`;
    if (!grupos.has(k)) grupos.set(k, []);
    // PPLA y PPLC: capitales.
    grupos.get(k).push([nombre, Math.round(lat * 1e3) / 1e3, Math.round(lon * 1e3) / 1e3, Math.max(nivel(+r[14]), r[7] === 'PPLA' || r[7] === 'PPLC' ? 2 : 0)]);
    n++;
  }
}
const g = [...grupos].map(([k, l]) => [...k.split('|'), l]);
writeFileSync(new URL('../server/data/vecinas.json', import.meta.url), `{"fuente":"GeoNames (geonames.org), CC BY 4.0","grupos":[\n${g.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`);
console.log(n, 'localidades en', g.length, 'grupos');
