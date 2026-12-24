/**
 * Genera src/map/limites.json: los límites internos de cada provincia o estado, para verlos de lejos (el mapa de fondo los trae recién
 * de cerca). Solo líneas y una sola vez cada una.
 *  - br: municipios de Paraná, Santa Catarina y Río Grande del Sur. IBGE, API de malhas.
 *  - ar: departamentos y partidos; cl: provincias. OpenStreetMap (ODbL), de las teselas de OpenFreeMap. (En el archivo de Georef los bordes
 *    de dos vecinos no coinciden y las líneas salen cortadas.)
 *  - pr: provincias, estados y regiones de Sudamérica, y los departamentos de Uruguay y Paraguay (para OpenStreetMap son lo mismo).
 *
 * Uso: npm i --no-save topojson-server topojson-client topojson-simplify world-atlas && node scripts/build-limites.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { VectorTile } from '@mapbox/vector-tile';
import * as pbf from 'pbf';
import { feature, mesh } from 'topojson-client';
import { topology } from 'topojson-server';
import { presimplify, simplify } from 'topojson-simplify';

const bajar = async (u) => {
  for (let k = 0; ; k++) {
    const r = await fetch(u).catch(() => null);
    if (r?.ok) return r;
    if (k > 3) throw new Error(`${u}: ${r?.status}`);
    await new Promise((s) => setTimeout(s, 1500 * 2 ** k));
  }
};
const r3 = (v) => Math.round(v * 1000) / 1000;
const redondear = (ls) => ls.map((l) => l.map(([x, y]) => [r3(x), r3(y)]).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1])).filter((l) => l.length > 1);
/** Área mínima (grados²) de los quiebres que quedan: unos 500 m. */
const QUIEBRE = 4e-5;

async function brasil() {
  const out = [];
  for (const uf of [41, 42, 43]) {
    const t = await (await bajar(`https://servicodados.ibge.gov.br/api/v3/malhas/estados/${uf}?formato=application/json&qualidade=minima&intrarregiao=municipio`)).json();
    out.push(...mesh(t, Object.values(t.objects)[0], (a, b) => a !== b).coordinates);
  }
  return out;
}

/** Límites de un nivel de OpenStreetMap adentro de un país (`id`: su código en Natural Earth; null: todo el rectángulo). */
async function osm(id, nivel, [x0, x1], [y0, y1], Z = 9, quiebre = QUIEBRE) {
  const w = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-50m.json'), 'utf8'));
  const polis = feature(w, w.objects.countries.geometries.find((x) => x.id === (id ?? '032'))).geometry.coordinates.map((p) => p[0]);
  const adentro = (x, y) => !id || polis.some((r) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    return c;
  });
  const N = 2 ** Z, lon = (x) => (x / N) * 360 - 180, lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
  const ts = [];
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) {
    let si = false;
    for (let i = 0; i <= 8 && !si; i++) for (let j = 0; j <= 8 && !si; j++) si = adentro(lon(x + i / 8), lat(y + j / 8));
    if (si) ts.push([x, y]);
  }
  const { tiles } = await (await bajar('https://tiles.openfreemap.org/planet')).json(), Pbf = pbf.default ?? pbf.PbfReader, out = [];
  let q = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (q < ts.length) {
      const [x, y] = ts[q++], b = new Uint8Array(await (await bajar(tiles[0].replace('{z}', Z).replace('{x}', x).replace('{y}', y))).arrayBuffer());
      const l = new VectorTile(new Pbf(b)).layers.boundary;
      for (let i = 0; i < (l?.length ?? 0); i++) {
        const f = l.feature(i), E = f.extent;
        if (f.properties.admin_level !== nivel || f.properties.maritime === 1 || f.properties.disputed === 1) continue;
        for (const s of f.loadGeometry()) {
          // Cada tesela trae un borde de más que ya está en la vecina.
          let tira = [];
          const cortar = () => { if (tira.length > 1 && adentro(...tira[tira.length >> 1])) out.push(tira); tira = []; };
          for (let k = 1; k < s.length; k++) {
            // La parte del segmento que cae adentro de la tesela (Liang-Barsky).
            const a = s[k - 1], b = s[k], dx = b.x - a.x, dy = b.y - a.y;
            let u = 0, v = 1;
            for (const [d, r] of [[-dx, a.x], [dx, E - a.x], [-dy, a.y], [dy, E - a.y]]) {
              if (!d) { if (r < 0) v = -1; }
              else if (d < 0) u = Math.max(u, r / d);
              else v = Math.min(v, r / d);
            }
            if (u >= v) { cortar(); continue; }
            const en = (f) => [lon(x + (a.x + dx * f) / E), lat(y + (a.y + dy * f) / E)];
            if (!tira.length) tira.push(en(u));
            tira.push(en(v));
            if (v < 1) cortar();
          }
          cortar();
        }
      }
    }
  }));
  const t = simplify(presimplify(topology({ d: { type: 'MultiLineString', coordinates: out } })), quiebre);
  console.log(id, ts.length, 'teselas');
  return feature(t, t.objects.d).geometry.coordinates;
}

const [ar, br, cl, pr] = await Promise.all([osm('032', 5, [150, 181], [286, 354]), brasil(), osm('152', 6, [146, 162], [280, 354]), osm(null, 4, [34, 52], [58, 89], 7, 3e-4)]);
const features = Object.entries({ ar, br, cl, pr }).map(([p, c]) => ({ type: 'Feature', properties: { p }, geometry: { type: 'MultiLineString', coordinates: redondear(c) } }));
for (const f of features) console.log(f.properties.p, f.geometry.coordinates.length, 'líneas', f.geometry.coordinates.flat().length, 'puntos');
writeFileSync(new URL('../src/map/limites.json', import.meta.url), JSON.stringify({ type: 'FeatureCollection', features }));
