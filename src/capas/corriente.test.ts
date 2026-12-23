import { test } from 'node:test';
import assert from 'node:assert/strict';
import { N, NI, latDe } from '../../shared/grilla.ts';
import { corriente, separacionLineas } from './corriente.ts';

const chorro = () => {
  const v = new Float32Array(N), u = new Float32Array(N), w = new Float32Array(N);
  for (let q = 0; q < N; q++) {
    const lat = latDe(Math.floor(q / NI));
    v[q] = 250 * Math.exp(-(((lat + 35) / 7) ** 2)) * (1 - 0.001 * Math.abs((q % NI) - 75));
    u[q] = v[q] / 3.6;
  }
  return { v, u, w };
};

test('chorro: las líneas siguen al viento fuerte, separadas, y marcan el núcleo', () => {
  const { v, u, w } = chorro(), c = corriente(v, u, w, 3, 120);
  assert.ok(c.tramos.length > 4);
  for (const t of c.tramos) for (const [, lat] of t.p) assert.ok(Math.abs(lat + 35) < 7, String(lat));
  for (const p of c.puntas) assert.ok(Math.abs(p.r - 90) < 1, 'va hacia el este');
  const lats = [...new Set(c.tramos.map((t) => t.p[0][1]))].sort((a, b) => a - b);
  for (let i = 1; i < lats.length; i++) assert.ok(lats[i] - lats[i - 1] >= 0.8, lats.join());
  assert.equal(c.nucleos[0].kmh, 250);
  assert.ok(Math.abs(c.nucleos[0].p[1] + 35) <= 0.5);
});

test('chorro: sin viento fuerte no dibuja nada y con huecos no se rompe', () => {
  const z = new Float32Array(N), x = corriente(z, z, z, 3, 120);
  assert.deepEqual([x.tramos.length, x.puntas.length, x.nucleos.length], [0, 0, 0]);
  const { v, u, w } = chorro();
  for (let q = 0; q < N; q += 5) v[q] = NaN;
  assert.ok(corriente(v, u, w, 3, 120).tramos.every((t) => t.p.flat().every(Number.isFinite)));
  assert.ok(separacionLineas(3) > separacionLineas(6));
});
