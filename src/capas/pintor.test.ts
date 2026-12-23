import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imagenDe } from './pintor.ts';

test('de la dirección de una tesela sale de qué imagen es, igual que en la fuente del mapa', () => {
  assert.equal(imagenDe('satelite/teselas/ir/20263570050/5/10/18.png?v=0'), 'satelite/teselas/ir/20263570050/');
  assert.equal('nbval://satelite/teselas/ir/20263570050/{z}/{x}/{y}.png?v=0&k=a'.slice(8).split('{z}')[0], 'satelite/teselas/ir/20263570050/');
});
