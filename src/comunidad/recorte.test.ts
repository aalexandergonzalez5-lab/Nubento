import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ajustar, mover, ZOOM_MAX } from './recorte.ts';

test('recorte: nunca queda un borde vacío, ni alejando ni moviendo de más', () => {
  assert.deepEqual(ajustar({ x: 0, y: 0, z: 0.2, giro: 5 }, 400, 200), { x: 100, y: 100, z: 1, giro: 1 });
  assert.equal(ajustar({ x: 0, y: 0, z: 99, giro: 0 }, 400, 200).z, ZOOM_MAX);
  for (let giro = 0; giro < 4; giro++)
    for (const [dx, dy] of [[9, 9], [-9, 9], [9, -9], [-9, -9]]) {
      const e = mover({ x: 200, y: 100, z: 2, giro }, dx, dy, 400, 200);
      assert.ok(e.x >= 50 && e.x <= 350 && e.y >= 50 && e.y <= 150);
    }
});
test('recorte: la foto sigue al dedo también girada', () => {
  const e = { x: 200, y: 200, z: 2, giro: 0 }, m = (giro: number) => { const r = mover({ ...e, giro }, 0.1, 0, 400, 400); return [r.x, r.y]; };
  assert.deepEqual([m(0), m(1), m(2), m(3)], [[180, 200], [200, 220], [220, 200], [200, 180]]);
});
