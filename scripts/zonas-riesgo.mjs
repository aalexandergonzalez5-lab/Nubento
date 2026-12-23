/**
 * Arma src/inicio/zonas.ts: en qué provincia o país cae cada casilla del mapa de riesgo.
 * Uso: node scripts/zonas-riesgo.mjs <carpeta con world-atlas y topojson-client instalados>
 * Países: Natural Earth 1:50m (dominio público). Provincias: server/data/departamentos.json (IGN vía Georef).
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const req = createRequire(`${process.argv[2]}/x.js`);
const { feature } = req('topojson-client');
const w = JSON.parse(readFileSync(`${process.argv[2]}/node_modules/world-atlas/countries-50m.json`, 'utf8'));
const ds = JSON.parse(readFileSync('server/data/departamentos.json', 'utf8')).departamentos;
const en = (x, y, rs) => {
  let d = false;
  for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) d = !d;
  return d;
};
// A qué provincia o país cae cada casilla del mapa de riesgo (la grilla de shared/riesgo.ts), en tramos «índice.largo».
const { CAJA, latDe, lonDe } = await import('../shared/riesgo.ts');
const PAIS = { Chile: 'Chile', Uruguay: 'Uruguay', Paraguay: 'Paraguay', Brazil: 'Brasil' };
const fs = feature(w, w.objects.countries).features.filter((f) => PAIS[f.properties.name]).map((f) => ({ n: PAIS[f.properties.name], g: f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates }));
const nombres = [], tramos = [];
let ult = -1, largo = 0;
for (let j = 0; j < CAJA.nj; j++)
  for (let i = 0; i < CAJA.ni; i++) {
    const x = lonDe(i), y = latDe(j);
    const d = ds.find((q) => x >= q.b[0] && x <= q.b[2] && y >= q.b[1] && y <= q.b[3] && q.g.some((g) => en(x, y, g)));
    let n = d ? d.p : (fs.find((f) => f.g.some((g) => en(x, y, g)))?.n ?? null);
    // De Brasil, solo el sur: hasta un poco más arriba de Paraguay.
    if (n === 'Brasil' && y > -22.5) n = null;
    if (n === 'Ciudad Autónoma de Buenos Aires') n = 'Buenos Aires';
    if (n?.startsWith('Tierra del Fuego')) n = 'Tierra del Fuego';
    if (n && !nombres.includes(n)) nombres.push(n);
    const v = n ? nombres.indexOf(n) + 1 : 0;
    if (v === ult) largo++;
    else { if (largo) tramos.push(`${ult}.${largo}`); ult = v; largo = 1; }
  }
tramos.push(`${ult}.${largo}`);

writeFileSync('src/inicio/zonas.ts', `/** Hecho por scripts/zonas-riesgo.mjs. Países: Natural Earth (dominio público); provincias: IGN vía Georef. */\n/** Provincia o país de cada casilla del mapa de riesgo: «índice (0: ninguno).cuántas seguidas». */\nexport const ZONAS = ${JSON.stringify(nombres)};\nexport const ZONAS_EN =\n  '${tramos.join(' ')}';\n`);
console.log(tramos.length, nombres.join());
