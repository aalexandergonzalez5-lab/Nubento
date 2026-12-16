/**
 * Genera server/data/departamentos.json a partir del GeoJSON oficial de Georef
 * (datos.gob.ar, fuente IGN, CC BY 4.0). Se corre a mano cuando se quiera actualizar:
 *   node scripts/build-departamentos.ts [ruta-local.geojson]
 * Sin argumento lo descarga de infra.datos.gob.ar.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const URL = 'https://infra.datos.gob.ar/georef/departamentos.geojson';
const OUT = join(import.meta.dirname, '../server/data/departamentos.json');

const src = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(URL)).text();
const gj = JSON.parse(src);

const r4 = (n: number) => Math.round(n * 1e4) / 1e4; // ~11 m: de sobra para nombrar zonas
const out = gj.features.map((f: any) => {
  const g = f.geometry;
  const polys: number[][][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const pp = polys.map((p) =>
    p.map((ring) =>
      ring.map(([x, y]) => {
        b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
        return [r4(x), r4(y)];
      }),
    ),
  );
  return {
    id: f.properties.id,
    n: f.properties.nombre,
    c: f.properties.categoria,
    p: f.properties.provincia.nombre,
    b: b.map(r4),
    g: pp,
  };
});

writeFileSync(
  OUT,
  JSON.stringify({
    fuente: 'Georef / IGN — datos.gob.ar (CC BY 4.0)',
    url: URL,
    generado: new Date().toISOString(),
    departamentos: out,
  }),
);
console.log(`${out.length} departamentos → ${OUT}`);
