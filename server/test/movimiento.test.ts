import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { MOV_H, MOV_U, MOV_W } from '../../shared/movimiento.ts';
import { SAT_GRID } from '../../shared/satelite.ts';
import { correr } from '../../src/capas/logic.ts';
import { pasoMs } from '../../src/capas/options.ts';
import { movimiento, Movimientos } from '../movimiento.ts';

const { W, H } = SAT_GRID;
/** Suelo tibio y una nube fría redonda con relieve, con el centro en (x, y) puntos. */
const cielo = (x: number, y: number) => {
  const g = new Uint8Array(W * H).fill(190);
  for (let j = -90; j <= 90; j++) for (let i = -90; i <= 90; i++) {
    const d = Math.hypot(i, j);
    if (d < 90) g[(y + j) * W + x + i] = Math.round(180 - 110 * (1 - d / 90) + 8 * Math.sin(i / 9) * Math.cos(j / 11));
  }
  return g;
};
const en = (m: Int8Array, x: number, y: number) => {
  const k = 2 * (Math.floor(y / 8) * MOV_W + Math.floor(x / 8));
  return [(m[k] * MOV_U) / SAT_GRID.step, (m[k + 1] * MOV_U) / SAT_GRID.step];
};

test('una nube que se corre: la flecha va para donde fue, y al suelo despejado no le pasa nada', () => {
  const m = movimiento(cielo(500, 700), cielo(508, 694));
  assert.equal(m.length, MOV_W * MOV_H * 2);
  // 8 puntos al este y 6 al norte.
  const [e, n] = en(m, 504, 697);
  assert.ok(Math.abs(e - 8) < 1.2 && Math.abs(n - 6) < 1.2, `${e} ${n}`);
  assert.deepEqual(en(m, 1000, 200), [0, 0]);
});

test('imágenes iguales: no se mueve nada', () => {
  assert.ok(movimiento(cielo(500, 700), cielo(500, 700)).every((v) => v === 0));
});

test('se busca por la hora, se guarda lo calculado y sin imagen no se inventa', () => {
  let leidas = 0;
  const T = Date.UTC(2026, 11, 23, 18), M = new Movimientos({
    guardadas: () => [{ id: 'a', t: T }, { id: 'b', t: T + 600_000 }],
    irFrame: (id) => (leidas++, { ir: cielo(id === 'a' ? 500 : 504, 700) }),
  });
  const z = M.entre(T + 20_000, T + 600_000)!;
  assert.equal(gunzipSync(z).length, MOV_W * MOV_H * 2);
  assert.equal(M.entre(T, T + 600_000), z);
  assert.equal(leidas, 2);
  assert.equal(M.entre(T, T + 1_800_000), null);
});

test('animación: con muchas imágenes cada paso dura menos, y una figura se corre entera', () => {
  assert.equal(pasoMs(7), 620);
  assert.ok(pasoMs(37) < 330 && pasoMs(200) === 280);
  const g = { coordinates: [[[1, 2], [3, 4]]] as unknown };
  correr(g, 1, -1);
  assert.deepEqual(g.coordinates, [[[2, 1], [4, 3]]]);
});
