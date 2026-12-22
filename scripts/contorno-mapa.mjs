/**
 * Arma src/inicio/contorno.ts: países y provincias en una sola línea, para el mapita del inicio.
 * Uso: node scripts/contorno-mapa.mjs <carpeta con world-atlas, topojson-client y topojson-server instalados>
 * Países: Natural Earth 1:50m (dominio público). Provincias: server/data/departamentos.json (IGN vía Georef).
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const req = createRequire(`${process.argv[2]}/x.js`);
const { mesh } = req('topojson-client'), { topology } = req('topojson-server');
const BOX = { w: -80, e: -45, n: -15, s: -60 }, W = 420;
const my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const K = W / (((BOX.e - BOX.w) * Math.PI) / 180);
const xy = ([lon, lat]) => [((lon - BOX.w) * Math.PI) / 180 * K, (my(BOX.n) - my(lat)) * K];
const dentro = ([x, y]) => x > -8 && x < W + 8 && y > -8 && y < (my(BOX.n) - my(BOX.s)) * K + 8;
function linea(lineas, min) {
  let d = '';
  for (const l of lineas) {
    let prev = null, abierta = false;
    const pts = l.map((p) => xy(p));
    const largo = pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    if (largo < min) continue;
    pts.forEach((p, i) => {
      if (!dentro(p)) return void (abierta = false);
      if (abierta && i < pts.length - 1 && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.9) return;
      d += `${abierta ? 'L' : 'M'}${p.map((v) => +v.toFixed(1)).join(' ')}`;
      abierta = true;
      prev = p;
    });
  }
  return d;
}
const w = JSON.parse(readFileSync(`${process.argv[2]}/node_modules/world-atlas/countries-50m.json`, 'utf8'));
const paises = linea(mesh(w, w.objects.countries).coordinates, 3);
const ds = JSON.parse(readFileSync('server/data/departamentos.json', 'utf8')).departamentos;
// Los departamentos vienen simplificados de a uno (los bordes vecinos no coinciden): se cuadricula a qué provincia cae
// cada celda, se toman los bordes entre provincias y se suavizan.
const P = 0.1, en = (x, y, rs) => {
  let d = false;
  for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) d = !d;
  return d;
};
const celdas = [];
for (let i = 0; i < 210; i++)
  for (let j = 0; j < 340; j++) {
    const x = -74 + i * P, y = -55.5 + j * P, cx = x + P / 2, cy = y + P / 2;
    const d = ds.find((q) => cx >= q.b[0] && cx <= q.b[2] && cy >= q.b[1] && cy <= q.b[3] && q.g.some((g) => en(cx, cy, g)));
    const r = (v) => +v.toFixed(2);
    if (d) celdas.push({ type: 'Feature', properties: { p: d.p }, geometry: { type: 'Polygon', coordinates: [[[r(x), r(y)], [r(x), r(y + P)], [r(x + P), r(y + P)], [r(x + P), r(y)], [r(x), r(y)]]] } });
  }
const t = topology({ d: { type: 'FeatureCollection', features: celdas } });
const suave = (l) => {
  for (let k = 0; k < 6; k++) l = l.map((p, i) => (i && i < l.length - 1 ? [0, 1].map((c) => (l[i - 1][c] + 2 * p[c] + l[i + 1][c]) / 4) : p));
  return l;
};
const prov = linea(mesh(t, t.objects.d, (a, b) => a !== b && a.properties.p !== b.properties.p).coordinates.map(suave), 5);
writeFileSync('src/inicio/contorno.ts', `/** Hecho por scripts/contorno-mapa.mjs. Misma proyección y recorte que /api/modelos/ambiente/*.png. Países: Natural Earth (dominio público); provincias: IGN vía Georef. */\nexport const PAISES =\n  '${paises}';\nexport const PROVINCIAS =\n  '${prov}';\n`);
console.log(paises.length, prov.length);
