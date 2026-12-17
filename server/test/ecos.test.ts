import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clutterMask, countFlips, dropStreaks, presenceBits } from '../providers/webmet/ecos.ts';

test('ecos fijos: el que titila se marca; la lluvia que llega y se va, no; con un día, también el quieto y parejo', () => {
  const W = 8, H = 8, n = 24;
  const seq: Float32Array[] = [];
  for (let k = 0; k < n; k++) {
    const d = new Float32Array(W * H).fill(NaN);
    if (k % 3 !== 0) d[2 * W + 2] = 22 + (k % 4); // terreno que titila
    if (k >= 4 && k < 20) d[5 * W + 5] = 20 + (k % 5) * 6; // lluvia: 16 barridos seguidos
    d[0] = 30 + (k % 2); // eco quieto y parejo
    seq.push(d);
  }
  const cnt = new Uint16Array(W * H), s1 = new Float32Array(W * H), s2 = new Float32Array(W * H);
  for (const d of seq) d.forEach((v, i) => { if (!Number.isNaN(v)) { cnt[i]++; s1[i] += v; s2[i] += v * v; } });
  const flips = countFlips(seq.map(presenceBits), W * H);
  assert.equal(flips[5 * W + 5], 2);
  const h = { cnt, s1, s2, flips, n, W, H, steady: false };
  const m = clutterMask(h);
  assert.equal(m[2 * W + 2], 1, 'terreno');
  assert.equal(m[5 * W + 5], 0, 'lluvia');
  assert.equal(m[0], 0, 'quieto: solo con un día');
  assert.equal(clutterMask({ ...h, steady: true })[0], 1);
  assert.equal(clutterMask({ ...h, n: 6 })[2 * W + 2], 0, 'pocos barridos: no se decide');
});

test('franjas: una línea fina y débil que apunta al radar se borra; una tormenta, no; un puntito suelto, sí', () => {
  const W = 64, H = 64;
  const d = new Float32Array(W * H).fill(NaN);
  // Radar a la izquierda, en (−40, 10): franja horizontal en la fila 10, de x = 5 a 50.
  for (let x = 5; x <= 50; x++) d[10 * W + x] = 22;
  // Tormenta redonda.
  for (let y = 35; y < 50; y++) for (let x = 20; x < 35; x++) if (Math.hypot(x - 27, y - 42) < 7) d[y * W + x] = 50;
  // Puntito suelto.
  d[60 * W + 60] = 15;
  const gone = dropStreaks(d, W, H, { rx: -40, ry: 10, kmPx: 1 });
  assert.ok(Number.isNaN(d[10 * W + 20]), 'franja borrada');
  assert.ok(Number.isNaN(d[60 * W + 60]), 'puntito borrado');
  assert.equal(d[42 * W + 27], 50, 'la tormenta queda');
  assert.equal(gone, 46 + 1);
  // La misma franja pero perpendicular al radar (radar arriba): no es interferencia.
  const e = new Float32Array(W * H).fill(NaN);
  for (let x = 5; x <= 50; x++) e[10 * W + x] = 22;
  assert.equal(dropStreaks(e, W, H, { rx: 27, ry: -100, kmPx: 1 }), 0);
});
