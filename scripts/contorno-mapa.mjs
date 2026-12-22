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
// Tierra, para pintar el fondo y recortar el riesgo en la costa: anillos cerrados, con lo de afuera apretado contra el borde.
const land = JSON.parse(readFileSync(`${process.argv[2]}/node_modules/world-atlas/land-50m.json`, 'utf8'));
const { feature } = req('topojson-client');
const H = (my(BOX.n) - my(BOX.s)) * K;
let tierra = '';
for (const f of feature(land, land.objects.land).features)
  for (const pol of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
    for (const an of pol) {
      const ps = [];
      for (const q of an) {
        const [x, y] = xy([q[0], Math.max(-80, Math.min(80, q[1]))]);
        const p = [+Math.max(-6, Math.min(W + 6, x)).toFixed(1), +Math.max(-6, Math.min(H + 6, y)).toFixed(1)], u = ps.at(-1);
        if (!u || Math.hypot(p[0] - u[0], p[1] - u[1]) >= 0.9) ps.push(p);
      }
      const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
      if (ps.length < 4 || (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) < 3) continue;
      tierra += `M${ps.map((p) => p.join(' ')).join('L')}Z`;
    }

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

writeFileSync('src/inicio/contorno.ts', `/** Hecho por scripts/contorno-mapa.mjs. Mercator de 80° a 45° O y de 15° a 60° S, 420 de ancho (enMapa, riesgo-cuentas.ts). Países: Natural Earth (dominio público); provincias: IGN vía Georef. */\nexport const PAISES =\n  '${paises}';\nexport const PROVINCIAS =\n  '${prov}';\nexport const TIERRA =\n  '${tierra}';\n/** Provincia o país de cada casilla del mapa de riesgo: «índice (0: ninguno).cuántas seguidas». */\nexport const ZONAS = ${JSON.stringify(nombres)};\nexport const ZONAS_EN =\n  '${tramos.join(' ')}';\n`);
console.log(paises.length, prov.length, tierra.length, tramos.length, nombres.join());
