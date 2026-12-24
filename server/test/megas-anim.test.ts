import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { LongFlashMark } from '../../shared/rayos.ts';
import { avance, crece, PintorMegas, preparar } from '../../src/capas/megas-anim.ts';

const T = Date.UTC(2026, 11, 24, 12), MIN = 60_000;
const f = (o: Partial<LongFlashMark> = {}): LongFlashMark => ({ t: new Date(T + 5 * MIN).toISOString(), s: 4, km: 150, lon: -60, lat: -32, a: [-61, -32], b: [-59, -32], parts: 2, pts: [[-59, -32, 4], [-61, -32, 0], [-60, -32, 2], [-60, -31, 2]], edges: [[0, 2], [1, 2], [2, 3]], ...o });

test('megarrayo: crece desde donde empezó, en orden y sin que nada aparezca de golpe', () => {
  const m = preparar(f())!;
  assert.equal(m.ini, 1);
  // La unión va siempre del punto que se vio antes al de después.
  assert.deepEqual(m.uniones.map((u) => [u.i, u.j]), [[2, 0], [1, 2], [2, 3]]);
  // Hasta los dos extremos es el canal; lo otro, una rama.
  assert.deepEqual(m.uniones.map((u) => u.canal), [true, true, false]);
  const en = (p: number) => m.uniones.map((u) => +avance(u, p).toFixed(2));
  assert.deepEqual(en(0), [0, 0, 0]);
  assert.deepEqual(en(0.25), [0, 0.5, 0]);
  assert.deepEqual(en(0.75), [0.5, 1, 1]);
  assert.deepEqual(en(1), [1, 1, 1]);
  assert.ok(m.uniones.every((u) => u.b - u.a >= 0.049 && u.b <= 1 && u.a >= 0));
  assert.equal(preparar(f({ pts: undefined })), null);
});

test('megarrayo: nace a su hora, dura lo suyo y al volver a empezar se limpia', () => {
  const p = new PintorMegas([f(), f({ km: 70 }), f({ t: new Date(T - MIN).toISOString() })], 100);
  assert.equal(p.avanzar(T, 0), false, 'los de antes del primer cuadro no aparecen ya hechos');
  assert.equal(p.avanzar(T + 4 * MIN, 1), false);
  assert.equal(p.avanzar(T + 6 * MIN, 1.5), true);
  // Aunque la hora quede quieta (final del video), sigue hasta apagarse.
  assert.equal(p.avanzar(T + 6 * MIN, 1.5 + crece(4) + 0.9), true);
  assert.equal(p.avanzar(T + 6 * MIN, 1.5 + crece(4) + 1), false);
  assert.equal(p.avanzar(T, 6), false);
  assert.equal(p.avanzar(T + 6 * MIN, 7), true);
  assert.equal(p.avanzar(T + 2 * MIN, 7.1), false);
});
