import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePixels, makeDecoder, mergeParts, paint, poolChildren, tileBbox, tileOf } from './recolor.ts';

const fx = (f: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../server/test/fixtures/webmet', f), 'utf8'));

test('lee el escalón exacto de cada color de la paleta lectora real (grc_rain)', () => {
  const colors: string[] = fx('colormap-COLMAX-grc_rain-real.json').colors;
  const d = makeDecoder(colors);
  const px = new Uint8ClampedArray(8); // 2 píxeles RGBA
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  px.set([...rgb(colors[137]), 255, 0, 0, 0, 0]);
  const idx = decodePixels(px, d);
  assert.deepEqual([...idx], [137, -1]);
  // Un color que no está en la tabla va al más parecido.
  const c = rgb(colors[200]);
  const near = decodePixels(new Uint8ClampedArray([c[0] + 1, c[1], c[2], 255]), d);
  assert.equal(near[0], 200);
});

test('pinta con la tabla elegida; Hi-Res duplica e interpola valores sin extender el eco', () => {
  // Tabla de 4 escalones: rojo creciente.
  const lut = new Uint8ClampedArray([0, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255, 255, 0, 0, 255]);
  // 2×1: escalón 1 a la izquierda, 3 a la derecha.
  const one = paint(new Int16Array([1, 3]), 2, 1, lut, 1);
  assert.deepEqual([...one.data], [100, 0, 0, 255, 255, 0, 0, 255]);
  const two = paint(new Int16Array([1, 3]), 2, 1, lut, 2);
  assert.equal(two.w, 4);
  assert.equal(two.h, 2);
  const row = [0, 1, 2, 3].map((x) => two.data[x * 4]);
  // Escalones 1 → 1,5 → 2,5 → 3 (redondeados a 1, 2, 3, 3): los del medio quedan entre los dos valores.
  assert.deepEqual(row, [100, 200, 255, 255]);
  // Sin dato a la derecha: la mitad derecha queda transparente.
  const edge = paint(new Int16Array([2, -1]), 2, 1, lut, 2);
  assert.deepEqual([0, 1, 2, 3].map((x) => edge.data[x * 4 + 3]), [255, 255, 0, 0]);
});

test('tileOf: Córdoba en zoom 7 cae en la tesela x 41, y 75 (cuenta a mano con la fórmula de Web Mercator)', () => {
  const t = tileOf(-64.19, -31.42, 7);
  assert.deepEqual([t.x, t.y], [41, 75]);
  assert.ok(t.fx >= 0 && t.fx < 1 && t.fy >= 0 && t.fy < 1);
  const o = tileOf(0, 0, 1);
  assert.deepEqual([o.x, o.y, o.fx, o.fy], [1, 1, 0, 0]);
});

test('mergeParts: máximo y radar más cercano', () => {
  // Tesela 2×1 del zoom 0: píxel izquierdo en el oeste, derecho en el este.
  const oeste = { idx: Int16Array.from([10, 50]), lat: 0, lon: -90 };
  const este = { idx: Int16Array.from([40, -1]), lat: 0, lon: 90 };
  assert.deepEqual([...mergeParts([oeste, este], 2, 1, 0, 0, 0, 'max')], [40, 50]);
  // Más cercano: a la izquierda gana el del oeste (10 aunque el otro tenga 40); a la derecha el del este no tiene
  // eco, así que queda el del oeste.
  assert.deepEqual([...mergeParts([oeste, este], 2, 1, 0, 0, 0, 'nearest')], [10, 50]);
  const b = tileBbox(1, 1, 0);
  assert.deepEqual(b.map((v) => Math.round(v)), [0, 0, 180, 85]);
});

test('poolChildren: conserva el máximo (y la velocidad más fuerte) al alejarse', () => {
  // 4 hijas de 4×4 → tesela de 4×4 (cada hija ocupa 2×2, bloques de 2×2).
  const s = 4;
  const kid = (vals: number[]) => Int16Array.from(vals);
  const a = kid([1, 1, 1, 1, 1, 9, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const out = poolChildren([a, null, null, kid(new Array(16).fill(-1))], 1, s, 'max');
  assert.deepEqual([...out], [9, 1, -1, -1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]);
  // Velocidad: centro 10; en el bloque hay 12 (débil) y 3 (fuerte hacia el radar) → queda 3.
  const v = kid([12, 3, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]);
  assert.equal(poolChildren([v, null, null, null], 1, s, 'absmax', 10)[0], 3);
});
