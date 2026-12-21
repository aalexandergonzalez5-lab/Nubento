import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coreHoles, HOLES_ZDR } from '../providers/webmet/ecos.ts';

const grid = (W: number, H: number, f: (x: number, y: number) => number) => {
  const a = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = f(x, y);
  return a;
};

test('agujero del filtro en medio de una tormenta: se rellena', () => {
  const raw = grid(20, 20, (x, y) => (Math.hypot(x - 10, y - 10) < 8 ? 55 : NaN));
  const filt = grid(20, 20, (x, y) => (Math.hypot(x - 10, y - 10) < 3 ? NaN : raw[y * 20 + x]));
  const m = coreHoles(filt, raw, 20, 20);
  assert.equal(m[10 * 20 + 10], 1);
  assert.equal(m[0], 0);
});

test('eco de terreno suelto (sin lluvia alrededor): no se rellena', () => {
  const raw = grid(20, 20, (x, y) => (Math.hypot(x - 10, y - 10) < 3 ? 50 : NaN));
  const filt = grid(20, 20, () => NaN);
  assert.equal(coreHoles(filt, raw, 20, 20).reduce((s, v) => s + v, 0), 0);
});

test('llovizna borrada al borde de la lluvia: no se rellena', () => {
  const raw = grid(20, 20, (x) => (x < 15 ? 25 : NaN));
  const filt = grid(20, 20, (x, y) => (x < 10 ? 25 : NaN));
  assert.equal(coreHoles(filt, raw, 20, 20).reduce((s, v) => s + v, 0), 0);
});

test('ZDR: hueco del filtro dentro de un núcleo de Z se rellena; ZDR borrado en eco débil, no', () => {
  const W = 20;
  const z = grid(W, W, (x, y) => (Math.hypot(x - 10, y - 10) < 8 ? (Math.hypot(x - 10, y - 10) < 4 ? 58 : 40) : 15));
  const raw = grid(W, W, () => 1);
  const filt = grid(W, W, (x, y) => (Math.hypot(x - 10, y - 10) < 3 || Math.hypot(x - 10, y - 10) >= 8 ? NaN : 1));
  const m = coreHoles(filt, raw, W, W, z, HOLES_ZDR);
  assert.equal(m[10 * W + 10], 1);
  assert.equal(m[0], 0);
});
