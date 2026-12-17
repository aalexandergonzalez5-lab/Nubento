import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meshText, sizeClass } from './poh-layer.ts';

test('tamaño del granizo: clase por cm y texto con objeto de referencia', () => {
  assert.equal(sizeClass(3), -1);
  assert.equal(sizeClass(5), 0);
  assert.equal(sizeClass(15), 1);
  assert.equal(sizeClass(25), 2);
  assert.equal(sizeClass(44), 3);
  assert.equal(sizeClass(90), 6);
  assert.equal(meshText(3), 'menudo o nada (menos de 0,5 cm)');
  assert.equal(meshText(16.8), '~1,5 cm · mediano, como una uva');
  assert.equal(meshText(47), '~4,5 cm · muy grande, como un huevo');
  assert.equal(meshText(85), '~8,5 cm · gigante, como un pomelo');
});
