import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conePolygon, frontBars, headingShort, uncertainty } from './trayectorias.ts';

test('marcas a lo ancho: perpendiculares al movimiento y más anchas lejos', () => {
  // Va hacia el este (x crece) a 1 px/min; ancho 4 px de cada lado; desvío posible 45°.
  const b = frontBars(10, 10, 1, 0, 4, 45, [15, 30]);
  assert.equal(b.length, 2);
  assert.deepEqual(b[0].a.map((v) => Math.round(v)), [25, 6 - 15]);
  assert.deepEqual(b[0].b.map((v) => Math.round(v)), [25, 14 + 15]);
  // A 30 min: medio ancho 4 + 30·tan 45° = 34.
  assert.equal(Math.round(b[1].b[1] - b[1].a[1]), 68);
  assert.deepEqual(frontBars(0, 0, 0, 0, 4, 10, [15]), []);
});

test('rumbo abreviado en 16 puntos', () => {
  assert.equal(headingShort(0), 'N');
  assert.equal(headingShort(67), 'ENE');
  assert.equal(headingShort(112), 'ESE');
  assert.equal(headingShort(250), 'OSO');
  assert.equal(headingShort(359), 'N');
});

test('incertidumbre: más ancha si las vecinas van para otro lado, con tope', () => {
  assert.equal(uncertainty({ heading: 90, kmh: 50 }).deg, 12);
  assert.equal(uncertainty({ heading: 90, kmh: 50, neighborHeadings: [90, 180] }).deg, 42);
  assert.equal(uncertainty({ heading: 90, kmh: 50, neighborHeadings: [270, 270] }).deg, 45);
});

test('zona: cerrada, y llega más lejos que el recorrido más probable', () => {
  const z = conePolygon(0, 0, 1, 0, 60, { deg: 12, speed: 0.2 }, 5);
  assert.deepEqual(z[0], z.at(-1));
  assert.ok(Math.max(...z.map((p) => p[0])) > 70);
});
