/**
 * Datos de las fotos del menú del mapa (src/capas/escena.ts): recorta una tormenta REAL de lo último del GOES-19.
 *   node scripts/escena-satelite.ts LON LAT carpeta-de-lluvia salida
 * LON LAT: la esquina noroeste. Deja salida/a.raw y b.raw (RGB) y rayos.json; a webp se pasan aparte (docs/escena-mapa.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { satTemp, visBright, SAT_GRID, VIS_GRID, type GridSpec } from '../shared/satelite.ts';
import { GlmFeed, httpGlm } from '../server/providers/glm/index.ts';
import { abiProcess, GoesSat } from '../server/providers/goes/index.ts';
import { SatRainNoaa } from '../server/providers/lluvia/index.ts';

const [lon0, lat0] = process.argv.slice(2, 4).map(Number);
const [dir, sal] = process.argv.slice(4);
/** Tamaño y píxeles por grado de longitud: los mismos que en escena.ts. */
const W = 798, H = 498, K = 165;
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const latDe = (y: number) => (Math.atan(Math.sinh(merc(lat0) - (y / K) * (Math.PI / 180))) * 180) / Math.PI;

const sat = new GoesSat(), glm = new GlmFeed();
const rain = new SatRainNoaa({ up: httpGlm(), read: abiProcess().rr, dir, hours: 24 });
await Promise.all([glm.refresh(Date.now(), 30), rain.refresh()]);
type Crudo = { time: number; ir: Uint8Array; vis?: Uint8Array; wv?: Uint8Array };
let cuadros: [string, Crudo][] = [];
// El visible y el vapor bajan de fondo.
for (let i = 0; i < 40 && !cuadros.length; i++) {
  await sat.wantVapor();
  await new Promise((r) => setTimeout(r, 2000));
  cuadros = [...(sat as unknown as { data: Map<string, Crudo> }).data.entries()].filter(([, f]) => f.vis && f.wv);
}
const [id, f] = cuadros[cuadros.length - 1];
const t = rain.at(f.time);
console.log('imagen', id, 'lluvia', t);

const bil = (g: Uint8Array, G: GridSpec, lon: number, lat: number, v: (c: number) => number) => {
  const x = (lon - G.w) / G.step - 0.5, y = (G.n - lat) / G.step - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const at = (a: number, b: number) => v(g[(j + b) * G.W + i + a]);
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
};
/** 0 = sin dato; 1–255 entre lo y hi. */
const q = (v: number | null, lo: number, hi: number) => (v === null || !Number.isFinite(v) ? 0 : 1 + Math.round(Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 254));
const a = Buffer.alloc(W * H * 3), b = Buffer.alloc(W * H * 3);
// La de «ahora» es el promedio de los últimos 3 cuadros: en uno solo quedan agujeros.
const log = (mm: number | null) => (mm && mm > 0.2 ? Math.log10(mm) : null);
// Acumulado: las últimas 3 h de lluvia estimada, sin ajustar (es solo para la foto).
const suma = new Float32Array(W * H), ahora = new Float32Array(W * H);
const cs = (await rain.frames('lluvia', 180)).frames;
for (const [i, c] of cs.entries())
  for (let y = 0; y < H; y++) {
    const lat = latDe(y + 0.5);
    for (let x = 0; x < W; x++) {
      const v = rain.value(c.id, lon0 + (x + 0.5) / K, lat) ?? 0;
      suma[y * W + x] += v / 6;
      if (i >= cs.length - 3) ahora[y * W + x] += v / 3;
    }
  }
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const lon = lon0 + (x + 0.5) / K, lat = latDe(y + 0.5), k = (y * W + x) * 3;
    a[k] = q(log(ahora[y * W + x]), -1, 2);
    a[k + 1] = q(log(suma[y * W + x]), -1, 2);
    a[k + 2] = q(bil(f.wv!, SAT_GRID, lon, lat, satTemp) - 273.15, -90, 10);
    b[k] = q(bil(f.ir, SAT_GRID, lon, lat, satTemp) - 273.15, -90, 30);
    b[k + 1] = q(bil(f.vis!, VIS_GRID, lon, lat, visBright), 0, 1) & 0xfc;
  }
const fl = (glm.flashesBetween(f.time - 10 * 60_000, f.time + 10 * 60_000) ?? [])
  .map((r) => [Math.round((r.lon - lon0) * K), Math.round(((merc(lat0) - merc(r.lat)) / (Math.PI / 180)) * K), Math.round(((f.time + 10 * 60_000 - r.t) / 60_000) * 10) / 10])
  .filter(([x, y]) => x >= 0 && x < W && y >= 0 && y < H);
mkdirSync(sal, { recursive: true });
writeFileSync(`${sal}/a.raw`, a);
writeFileSync(`${sal}/b.raw`, b);
writeFileSync(`${sal}/rayos.json`, JSON.stringify(fl));
console.log(fl.length, 'rayos');
process.exit(0);
