import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS, colorCampo, ORDEN, PARTES, SIN, type CampoId, type Parte } from '../../shared/campos.ts';
import { N } from '../../shared/grilla.ts';
import { cadaCuanto, decodificar, desde, rumbo, valores } from './campos-layer.ts';

test('mapas por nivel: el viento se dice por donde viene', () => {
  // Hacia el sur (v negativo) es viento del norte; hacia el este, del oeste.
  assert.deepEqual([rumbo(desde(0, -10)), rumbo(desde(10, 0)), rumbo(desde(-5, 5)), rumbo(359)], ['norte', 'oeste', 'sudeste', 'norte']);
});

test('mapas por nivel: lee lo que manda el servidor y respeta donde no hay dato', () => {
  const b = new Int16Array(N * 2).fill(50);
  b[0] = SIN;
  b.fill(-100, N);
  const m = decodificar(b.buffer, ['u850', 'v850']), x = valores('v850', m);
  assert.ok(Number.isNaN(x.v[0]));
  assert.ok(Math.abs(x.v[1] - Math.hypot(10, 20) * 3.6) < 1e-3);
  assert.throws(() => decodificar(b.buffer, ['u850']));
  const c = valores('cizalla', Object.fromEntries((['u10', 'v10', 'u500', 'v500'] as Parte[]).map((p, i) => [p, new Float32Array(N).fill([5, 0, 25, 0][i])])));
  assert.equal(c.v[7], 72);
});

test('mapas por nivel: escalas en orden, partes que existen y flechas nunca encimadas', () => {
  for (const [id, c] of Object.entries(CAMPOS) as [CampoId, (typeof CAMPOS)[CampoId]][]) {
    assert.ok(c.escala.every(([v], i) => !i || v > c.escala[i - 1][0]), id);
    assert.ok(c.partes.every((p) => ORDEN.includes(p)), id);
    // Lo que se guarda entra en 16 bits en toda la escala.
    assert.ok(Math.max(...c.escala.map(([v]) => Math.abs(v))) * PARTES[c.partes[0]] < 32767, id);
    assert.ok(c.marcas.every((v) => v > c.escala[0][0] && v < c.escala.at(-1)![0]), id);
    for (const [v, k] of c.escala) assert.equal(colorCampo(c.escala, v)[0], parseInt(k.slice(1, 3), 16));
  }
  for (let z = 2.5; z < 9; z += 0.25) {
    const px = (cadaCuanto(z) * 0.5 * 512 * 2 ** z) / 360;
    assert.ok(px >= 38, `${z}: ${px}`);
  }
});
