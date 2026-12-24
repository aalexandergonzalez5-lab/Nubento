import { strict as assert } from 'node:assert';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { alturaDe, BARRIDO_MS, derecho, derechoCon, paralaje } from '../../shared/paralaje.ts';
import { SAT_GRID as G, VIS_GRID, satCode, satTemp } from '../../shared/satelite.ts';
import { llevado, par, velocidad } from '../../src/capas/con-la-nube.ts';
import { MOV_H, MOV_PASO, MOV_U, MOV_W } from '../../shared/movimiento.ts';
import { HistoriaSat } from '../providers/goes/historia.ts';

const K = 208, h = alturaDe(satTemp(satCode(K)));
/** Una nube redonda vista por el satélite: su lugar verdadero es (lon, lat). */
const vista = (lon: number, lat: number, r = 0.3) => {
  const p = paralaje(lon, lat), x = lon + p[0] * h, y = lat + p[1] * h, a = new Uint8Array(G.W * G.H).fill(satCode(293));
  for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) if (Math.hypot(G.w + (i + 0.5) * G.step - x, G.n - (j + 0.5) * G.step - y) < r) a[j * G.W + i] = satCode(K);
  return a;
};
const centro = (a: Uint8Array) => { let x = 0, y = 0, n = 0; for (let k = 0; k < a.length; k++) if (a[k] === satCode(K)) { x += k % G.W; y += Math.floor(k / G.W); n++; } return { lon: G.w + (x / n + 0.5) * G.step, lat: G.n - (y / n + 0.5) * G.step, n }; };

test('derecho: la nube queda en su lugar, del mismo tamaño y con la misma temperatura', () => {
  for (const [lon, lat] of [[-58.4, -34.6], [-68.5, -31.5], [-52, -28], [-67, -50]]) {
    const a = vista(lon, lat), b = derecho(a), antes = centro(a), c = centro(b);
    assert.ok(Math.hypot(antes.lon - lon, antes.lat - lat) > 0.06, 'el satélite la ve corrida');
    assert.ok(Math.abs(c.lon - lon) < 0.03 && Math.abs(c.lat - lat) < 0.03, `${c.lon} ${c.lat}`);
    assert.ok(Math.abs(c.n / antes.n - 1) < 0.08, `${antes.n} → ${c.n}`);
    assert.ok(b.every((v) => v === satCode(K) || v === satCode(293)), 'no inventa temperaturas');
  }
});

test('derecho: sin nubes no cambia nada, y el visible se corre igual', () => {
  const liso = new Uint8Array(G.W * G.H).fill(satCode(293));
  assert.deepEqual(derecho(liso), liso);
  const a = vista(-60, -33), d = derecho(a), vis = new Uint8Array(VIS_GRID.W * VIS_GRID.H), W = VIS_GRID.W;
  for (let j = 0; j < VIS_GRID.H; j++) for (let i = 0; i < W; i++) vis[j * W + i] = a[(j >> 1) * G.W + (i >> 1)] === satCode(K) ? 200 : 10;
  const v = derechoCon(vis, VIS_GRID, d);
  let mal = 0;
  for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) if ((v[2 * j * W + 2 * i] === 200) !== (d[j * G.W + i] === satCode(K))) mal++;
  assert.ok(mal < 90, `solo el borde: ${mal}`);
});

test('historia: lo guardado antes de la corrección se endereza solo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nb-hist-')), t = Math.floor(Date.now() / 600_000) * 600_000 - 1_800_000 + 20_000, id = '20263581500', a = vista(-58.4, -34.6);
  await writeFile(join(dir, `${id}-${t}.ir`), deflateSync(a));
  const q = new HistoriaSat(dir);
  await q.lista;
  assert.equal(q.hora(id), t + BARRIDO_MS);
  assert.deepEqual(q.ir(id), derecho(a));
  for (let k = 0; k < 40 && !(await readdir(dir)).every((f) => f.endsWith('.nub')); k++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(await readdir(dir), [`${id}-${t + BARRIDO_MS}.nub`]);
  const otra = new HistoriaSat(dir);
  await otra.lista;
  assert.deepEqual(otra.ir(id), derecho(a), 'no se corre dos veces');
});

test('los rayos acompañan a la tormenta hasta la hora de la imagen', () => {
  const M = 60_000, hs = [0, 10 * M, 20 * M], m = new Int8Array(MOV_W * MOV_H * 2), k = 2 * (Math.floor((-18 + 33) / MOV_PASO) * MOV_W + Math.floor((-60 + 76) / MOV_PASO));
  assert.deepEqual([par(hs, 5 * M), par(hs, 19 * M), par(hs, 25 * M), par(hs, -5), par([0], 5)], [[0, 10 * M], [10 * M, 20 * M], [10 * M, 20 * M], [0, 10 * M], null]);
  m[k] = 16; // 0,1° al este en 10 min
  const v = velocidad(m, 10 * M, -60 + 1e-6, -33 - 1e-6)!;
  assert.ok(Math.abs(v[0] - (16 * MOV_U) / 10) < 1e-9 && v[1] === 0);
  const [x, y] = llevado(v, -60, -33, 10 * M, 20 * M);
  assert.ok(Math.abs(x + 59.9) < 1e-6 && y === -33);
  assert.deepEqual(llevado(v, -60, -33, 25 * M, 20 * M), [-60, -33], 'los más nuevos que la imagen no se tocan');
  assert.deepEqual(llevado(null, -60, -33, 0, 20 * M), [-60, -33]);
  assert.ok(Math.abs(llevado(v, -60, -33, 0, 60 * M)[0] + 59.8) < 1e-6, 'como mucho 20 minutos');
});
