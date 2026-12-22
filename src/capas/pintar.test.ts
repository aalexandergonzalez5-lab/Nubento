import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rrCode } from '../../shared/lluvia.ts';
import { lutDe, pintar } from './pintar.ts';
import { colorAt, NUBENTO_PALETTES } from './paletas.ts';

const RR = NUBENTO_PALETTES.find((p) => p.family === 'rr')!;

test('cada código toma el color de su valor; sin dato, sin lluvia y por debajo de la escala no se pintan', () => {
  const lut = lutDe(RR, 0.1, false);
  assert.equal(lut[3], 0);
  assert.equal(lut[7], 0);
  const c = rrCode(20);
  const want = colorAt(RR.stops, 20)!;
  // El código redondea al 3 %: el color queda a pocos niveles del exacto.
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(lut[c * 4 + i] - want[i]) <= 12);
  assert.equal(lut[c * 4 + 3], 255);
  assert.equal(lutDe(RR, 0.5, false)[rrCode(0.3) * 4 + 3], 0);
});

test('suavizado: el doble de puntos, valores intermedios y sin extender la lluvia', () => {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let c = 2; c < 256; c++) lut.set([c, 0, 0, 255], c * 4);
  const uno = pintar(new Uint8Array([10, 30]), 2, 1, lut, false);
  assert.deepEqual([...uno.data], [10, 0, 0, 255, 30, 0, 0, 255]);
  const dos = pintar(new Uint8Array([10, 30]), 2, 1, lut, true);
  assert.deepEqual([dos.w, dos.h], [4, 2]);
  assert.deepEqual([0, 1, 2, 3].map((x) => dos.data[x * 4]), [10, 15, 25, 30]);
  const borde = pintar(new Uint8Array([10, 1]), 2, 1, lut, true);
  assert.deepEqual([0, 1, 2, 3].map((x) => borde.data[x * 4 + 3]), [255, 255, 0, 0]);
});
