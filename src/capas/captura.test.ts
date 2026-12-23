import { test } from 'node:test';
import assert from 'node:assert/strict';
import { videoFrames } from './captura.ts';
import { parseLink } from './enlace.ts';

test('video: solo cuadros con dato en todos los paneles, los últimos', () => {
  assert.deepEqual(videoFrames(6, (i) => i >= 2 && i !== 4), [2, 3, 5]);
  assert.deepEqual(videoFrames(20, () => true, 3), [17, 18, 19]);
});

test('video: si casi ninguno está completo, igual sale con los que haya', () => {
  assert.deepEqual(videoFrames(3, (i) => i === 0), [0, 1, 2]);
});

test('link compartido: se lee, y los de antes (con un producto que ya no está) también', () => {
  assert.deepEqual(parseLink('#r=-34.600,-58.400,7.2,lluvia'), { lat: -34.6, lng: -58.4, zoom: 7.2, product: 'lluvia' });
  assert.equal(parseLink('#r=-34.600,-58.400,7.2,colmax')!.product, 'colmax');
  assert.equal(parseLink('#r=-134,-58,7,lluvia'), null);
});
