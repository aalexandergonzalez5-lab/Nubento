/** Costas simples para los dibujos de Climatología (src/inicio/costas.ts), de Natural Earth 1:110m (dominio público).
 *  Uso: npm i --no-save topojson-client world-atlas && node scripts/costas-clima.mjs */
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';
const w = JSON.parse(readFileSync('node_modules/world-atlas/land-110m.json', 'utf8'));
const aros = feature(w, w.objects.land).features.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0])))
  // Las islas que cruzan la línea de cambio de fecha, de corrido (si no, queda una raya de lado a lado).
  .map((r) => (r.some(([x], i) => i && Math.abs(x - r[i - 1][0]) > 180) && r.every(([, y]) => Math.abs(y) < 60) ? r.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : r));
const n = (v) => String(Math.round(v * 10) / 10);
const camino = (ps) => { let d = '', a = ''; for (const [x, y] of ps) { const t = `${n(x)} ${n(y)}`; if (t !== a) d += `${d ? 'L' : 'M'}${t}`; a = t; } return `${d}Z`; };
/** Trópicos: x = longitud, y = −latitud. Solo lo que entra entre 48° S y 48° N. */
const plano = aros.filter((r) => r.some(([, y]) => Math.abs(y) < 48) && !r.every(([, y]) => y < -60)).map((r) => camino(r.map(([x, y]) => [x, Math.max(-50, Math.min(50, -y))]))).join('');
/** Desde arriba del Polo Sur: el radio es la distancia al polo en grados y Sudamérica queda arriba a la izquierda. */
const polar = aros.filter((r) => r.some(([, y]) => y < -8)).map((r) => camino(r.filter(([, y]) => y > -89.5).map(([x, y]) => { const q = Math.min(86, 90 + y), a = (x * Math.PI) / 180; return [q * Math.sin(a), -q * Math.cos(a)]; }))).join('');
writeFileSync('src/inicio/costas.ts', `/** Hecho con scripts/costas-clima.mjs. Natural Earth, dominio público. */\nexport const PLANO = '${plano}';\nexport const POLAR = '${polar}';\n`);
