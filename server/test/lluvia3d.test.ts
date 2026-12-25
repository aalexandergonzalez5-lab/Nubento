import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { rrCode } from '../../shared/lluvia.ts';
import { BLANCO, LL_H, LL_W } from '../../shared/mapa3d.ts';
import { SAT_GRID as G, satCode } from '../../shared/satelite.ts';
import { TIPOS } from '../../shared/tipo-precip.ts';
import { copos } from '../../src/tresd/copos.ts';
import { arbol, canal } from '../../src/tresd/rayos.ts';
import { GlmFeed } from '../providers/glm/index.ts';
import { Relieve } from '../relieve.ts';

const LON = -58, LAT = -32, T = Date.now() - 300_000, celda = (lon: number, lat: number) => Math.floor((G.n - lat) / G.step) * G.W + Math.floor((lon - G.w) / G.step);
const g = new Uint8Array(G.W * G.H).fill(1), tipo = new Uint8Array(G.W * G.H), k0 = celda(LON, LAT);
g[k0] = rrCode(40);
g[celda(-70, -50)] = rrCode(2);
tipo[celda(-70, -50)] = TIPOS.indexOf('nieve');
const nuevo = (lluvia: boolean) => new Relieve({
  imagenes: () => [{ id: 'f0', t: T }], ir: () => new Uint8Array(G.W * G.H).fill(satCode(250)), nucleos: async () => [], perfil: () => ({ hTrop: 15000, tTrop: 205, h20: 8000 }), nubes: () => null, rayos: () => [],
  lluvia: (t) => (lluvia && t === T ? { g, tipo } : null), formas: (a, b) => [{ t: (a + b) / 2, lon: LON, lat: LAT, p: [LON, LAT, LON + 0.1, LAT] }],
});

test('lluvia 3D: a la mitad del detalle no se pierde un chaparrón chico, y la nieve va aparte', async () => {
  const b = gunzipSync((await nuevo(true).lluvia('f0'))!), n = LL_W * LL_H, en = (lon: number, lat: number) => Math.floor((G.n - lat) / G.step / 2) * LL_W + Math.floor((lon - G.w) / G.step / 2);
  assert.equal(b.length, n * 2);
  assert.equal(b[en(LON, LAT)], rrCode(40));
  assert.equal(b[n + en(LON, LAT)], 0);
  assert.deepEqual([b[en(-70, -50)], b[n + en(-70, -50)]], [rrCode(2), 255]);
  assert.equal(BLANCO.length, TIPOS.length);
});

test('lluvia 3D: sin lluvia calculada para esa imagen, no se inventa', async () => {
  assert.equal(await nuevo(false).lluvia('f0'), null);
  assert.equal(await nuevo(true).lluvia('otra'), null);
});

test('rayos 3D: solo los de una imagen que existe, con su recorrido', () => {
  const r = nuevo(true).rayos3d(T)!;
  assert.deepEqual([r.desde, r.hasta], [T - 300_000, T]);
  assert.deepEqual(r.rayos, [[1500, -5800, -3200, -5790, -3200]]);
  assert.equal(nuevo(true).rayos3d(T + 1), null);
});

test('rayos 3D: del GLM salen los lugares de cada rayo, sin repetir los pegados ni mezclar rayos', async () => {
  const t0 = Date.UTC(2026, 11, 25, 4), groups = { t: Float64Array.from([t0, t0 + 2, t0 + 4, t0 + 6]), lat: Float32Array.from([-32, -32, -32, -35]), lon: Float32Array.from([-58, -57.99, -57.9, -60]), fid: Uint16Array.from([1, 1, 1, 2]) };
  const f = new GlmFeed({ text: async () => '<Key>GLM-L2-LCFA/2026/359/04/OR_GLM-L2-LCFA_G19_s20263590400000_e20263590400200_c20263590400210.nc</Key>', bytes: async () => new Uint8Array() }, async () => Object.assign([], { groups }));
  await f.refresh(t0 + 60_000);
  const xs = f.formas(t0 - 1000, t0 + 60_000);
  assert.deepEqual(xs.map((x) => x.p.length), [4, 2]);
  assert.ok(Math.abs(xs[0].p[2] + 57.9) < 1e-4);
  assert.equal(f.formas(t0 + 1000, t0 + 60_000).length, 0);
});

test('rayos 3D: el dibujo pasa por donde se vio la luz, une todo y ninguno toca el suelo', () => {
  const p: [number, number][] = [[0, 0], [30, 0], [10, 2], [20, 1]];
  assert.deepEqual(arbol(p), [[0, 2], [2, 3], [3, 1]]);
  const c = canal(p, 7, 12, 5);
  for (const [x, y] of p) assert.ok(c.some(({ a, b }) => [a, b].some((q) => Math.hypot(q[0] - x, q[1] - y) < 1e-6)));
  for (let s = 0; s < 40; s++) for (const { a, b, k } of [...canal([[0, 0]], 7, 12, s), ...canal(p, 6, 9, s)]) assert.ok(Math.min(a[2], b[2]) > 1 && Math.max(a[2], b[2]) < 13 && k >= 0 && k <= 1);
  // El mismo rayo se dibuja siempre igual.
  assert.deepEqual(canal(p, 7, 12, 5), c);
});

test('copos: el ruido de las nubes ocupa todo el rango y se repite sin costura', () => {
  const N = 16, c = copos(N), en = (x: number, y: number, z: number) => c[((z % N) * N + (y % N)) * N + (x % N)];
  let costura = 0, adentro = 0;
  for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) (costura += Math.abs(en(N - 1, y, z) - en(N, y, z))), (adentro += Math.abs(en(7, y, z) - en(8, y, z)));
  assert.ok(costura < adentro * 1.6, `${costura} ${adentro}`);
  assert.ok(Math.min(...c) < 10 && Math.max(...c) > 245);
});
