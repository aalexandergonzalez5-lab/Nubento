import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ptypeAreas, ptypeOf } from '../../shared/tipo-precip.ts';

const K = (c: number[]) => c.map((x) => x + 273.15);
const type = (z: number[], c: number[]) => ptypeOf(ptypeAreas(z, K(c)));

test('tipo de precipitación (Bourgouin): nieve, lluvia y aguanieve según la capa cálida del suelo', () => {
  // Todo bajo cero.
  assert.equal(type([0, 1000, 3000], [-2, -6, -18]), 'nieve');
  // Verano: 0 °C recién a 4 km.
  assert.equal(type([0, 1500, 4000, 6000], [20, 10, 0, -15]), 'lluvia');
  // Capa cálida finita pegada al suelo: +1,5 °C y 0 °C a 300 m → ~8 J/kg, entre 5,6 y 13,2: mezcla.
  const a = ptypeAreas([0, 300, 2000], K([1.5, 0, -8]));
  assert.ok(a.surfw > 5.6 && a.surfw < 13.2, `surfw ${a.surfw}`);
  assert.equal(ptypeOf(a), 'aguanieve');
});

test('tipo de precipitación (Bourgouin): capa cálida en altura → engelante u hielo', () => {
  // Suelo apenas bajo cero y una capa cálida gruesa arriba: la gota llega líquida y se congela al tocar → engelante.
  const fz = ptypeAreas([0, 500, 1000, 2000, 3000], K([-1, -0.5, 3, 3, -5]));
  assert.ok(fz.areape >= 2 && fz.areane < 46 + 0.66 * fz.areape);
  assert.equal(ptypeOf(fz), 'engelante');
  // Lo mismo con el suelo sobre cero: lluvia.
  assert.equal(type([0, 500, 1000, 2000, 3000], [0.5, -0.5, 3, 3, -5]), 'lluvia');
  // Capa cálida finita en altura y una capa fría gruesa y fuerte abajo: se vuelve a congelar → hielo.
  const ip = ptypeAreas([0, 1500, 1800, 2100, 3000], K([-10, -10, 1.5, 1.5, -8]));
  assert.ok(ip.areape >= 2 && ip.areane > 66 + 0.66 * ip.areape, JSON.stringify(ip));
  assert.equal(ptypeOf(ip), 'hielo');
});
