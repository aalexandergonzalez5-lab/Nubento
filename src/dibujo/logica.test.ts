import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aGeo, aLugar, aPlano, borrar, leer, simplificar, suavizar, type Punto, type Trazo } from './logica.ts';

const z = (k: Trazo['k'], p: Punto[], t?: string): Trazo => ({ k, p, color: '#facc15', g: 5, ...(t ? { t } : {}) });
const r = 0.0002;

test('dibujo: ida y vuelta al plano, suavizar y simplificar', () => {
  const p = aLugar(aPlano([-60.7, -31.6]));
  assert.ok(Math.abs(p[0] + 60.7) < 1e-9 && Math.abs(p[1] + 31.6) < 1e-9);
  assert.deepEqual(simplificar([[0, 0], [1, 0.01], [2, 0], [2, 2]], 0.1), [[0, 0], [2, 0], [2, 2]]);
  const s = suavizar([[0, 0], [1, 0], [1, 1]]);
  assert.deepEqual([s[0], s.at(-1)], [[0, 0], [1, 1]]);
  assert.ok(!s.some(([x, y]) => x === 1 && y === 0));
});

test('goma: corta el lápiz donde pasa, saca entero lo demás y no toca el resto', () => {
  const lapiz = z('lapiz', [[-62, -31], [-58, -31]]), pol = z('poligono', [[-62, -34], [-60, -34], [-60, -33]]), txt = z('texto', [[-55, -25]], 'A');
  const todos = [lapiz, pol, txt];
  assert.equal(borrar(todos, [-50, -40], [-50, -41], r), todos);
  const x = borrar(todos, [-60, -30.5], [-60, -31.5], r);
  assert.equal(x.length, 4);
  assert.ok(x[0]!.p.at(-1)![0] < -60 && x[1]!.p[0]![0] > -60 && x[0]!.p[0]![0] === -62);
  // El polígono se borra por el borde (también el que lo cierra), no por adentro.
  assert.equal(borrar(todos, [-60.4, -33.7], [-60.4, -33.7], r).length, 3);
  assert.deepEqual(borrar(todos, [-61, -33.2], [-61, -33.8], r).map((q) => q.k), ['lapiz', 'texto']);
  assert.deepEqual(borrar(todos, [-55, -25], [-55, -25], r).map((q) => q.k), ['lapiz', 'poligono']);
});

test('dibujo a capa: el círculo cierra, la punta mira para donde va, y lo guardado roto se descarta', () => {
  const g = aGeo([z('circulo', [[-60, -30], [-59, -30]]), z('flecha', [[-60, -30], [-58, -30]]), z('texto', [[-60, -30]], 'B')]) as { features: { properties: { q: string; r?: number }; geometry: { coordinates: Punto[] } }[] };
  assert.deepEqual(g.features.map((f) => f.properties.q), ['relleno', 'linea', 'linea', 'punta', 'texto']);
  const c = g.features[1]!.geometry.coordinates;
  assert.ok(Math.abs(c[0]![0] - c.at(-1)![0]) < 1e-9 && Math.abs(c[0]![0] + 59) < 1e-9);
  assert.equal(g.features[3]!.properties.r, 90);
  assert.deepEqual([leer(null), leer('x'), leer('[{"k":"lapiz","p":[[1,null]],"color":"#ffffff"}]')], [[], [], []]);
  assert.equal(leer(JSON.stringify([z('texto', [[-60, -30]], 'A')])).length, 1);
});
