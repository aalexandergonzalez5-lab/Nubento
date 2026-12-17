import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dissolveByLevel } from './disolver.ts';

const sq = (x: number, y: number, d: number) => ({ type: 'Polygon' as const, coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const area = (rings: number[][][]) =>
  rings.reduce((s, r, i) => {
    let a = 0;
    for (let k = 0; k < r.length - 1; k++) a += r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1];
    return s + (i === 0 ? 1 : -1) * Math.abs(a / 2);
  }, 0);

test('relleno por nivel: sin superposiciones y el nivel más alto arriba', () => {
  const out = dissolveByLevel([
    { level: 'naranja', geometry: sq(0, 0, 2) },
    { level: 'naranja', geometry: sq(1, 1, 2) }, // se pisa con la otra naranja
    { level: 'amarillo', geometry: sq(0, 0, 4) }, // debajo de las dos naranjas
  ]);
  assert.deepEqual(out.map((f) => f.properties.level), ['naranja', 'amarillo']);
  const nar = out[0].geometry.coordinates.reduce((s, p) => s + area(p as number[][][]), 0);
  const ama = out[1].geometry.coordinates.reduce((s, p) => s + area(p as number[][][]), 0);
  assert.ok(Math.abs(nar - 7) < 1e-9, `naranja ${nar}`); // 4 + 4 − 1 de la parte compartida
  assert.ok(Math.abs(ama - 9) < 1e-9, `amarilla ${ama}`); // 16 − 7
});
