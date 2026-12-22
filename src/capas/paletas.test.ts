import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCESSIBLE, colorAt, DARK_MAP_MIN, liftDarkColors, NUBENTO_PALETTES, PalError, parsePal, rgbHex, toPal, viridis } from './paletas.ts';

const EJEMPLO = 'Product: RR\nUnits: MM/H\nColor: 10 164 164 255 100 100 192\nColor4: 20 0 0 0 0\nSolidColor: 30 43 176 218\nColor: 40 255 0 0\n';

test('degradé con segundo color, transparencia, color fijo, nada por debajo del primero y último color arriba', () => {
  const p = parsePal(EJEMPLO, { id: 'x' });
  assert.equal(p.family, 'rr');
  assert.equal(colorAt(p.stops, 9.9), null);
  assert.deepEqual(colorAt(p.stops, 15), [132, 132, 224, 255]);
  assert.equal(colorAt(p.stops, 20)![3], 0);
  assert.deepEqual(colorAt(p.stops, 39), [43, 176, 218, 255]);
  assert.deepEqual(colorAt(p.stops, 90), [255, 0, 0, 255]);
});

test('acumulado en pulgadas: se convierte desde milímetros', () => {
  const p = parsePal('Product: OHA\nUnits: IN\nColor: 0 0 0 0\nColor: 1 254 0 0', { id: 'x' });
  assert.equal(p.family, 'acc');
  assert.equal(colorAt(p.stops, 12.7 * p.scale)![0], 127);
});

test('errores claros: producto no soportado, líneas rotas, sin colores', () => {
  assert.throws(() => parsePal('Product: BR\nColor: 0 1 2 3\nColor: 1 1 2 3', { id: 'x' }), PalError);
  assert.throws(() => parsePal('Product: RR\nColor: 10 255', { id: 'x' }), /mal formada/);
  assert.throws(() => parsePal('Product: RR\nColor: 10 1 2 3', { id: 'x' }), /al menos dos/);
  assert.throws(() => parsePal('Color: 10 1 2 3\nColor: 20 1 2 3', { id: 'x' }), /Product/);
  assert.equal(parsePal('Color: 10 1 2 3\nColor: 20 1 2 3', { id: 'x', family: 'acc' }).family, 'acc');
});

test('exportar e importar da la misma paleta', () => {
  for (const p of [parsePal(EJEMPLO, { id: 'x' }), ...NUBENTO_PALETTES, ...ACCESSIBLE]) {
    const q = parsePal(toPal(p), { id: 'copia' });
    assert.deepEqual(q.stops, p.stops, p.id);
    assert.equal(q.family, p.family, p.id);
  }
});

test('paletas para daltonismo: viridis va de violeta oscuro a amarillo y hay una por familia', () => {
  // Viridis original: #440154 → #fde725. La aproximación polinómica difiere en unos pocos niveles.
  const near = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]) <= 6);
  assert.ok(near(viridis(0), [0x44, 0x01, 0x54]), rgbHex(viridis(0)));
  assert.ok(near(viridis(1), [0xfd, 0xe7, 0x25]), rgbHex(viridis(1)));
  assert.deepEqual([...new Set(ACCESSIBLE.map((p) => p.family))].sort(), ['acc', 'rr']);
  for (const p of ACCESSIBLE) assert.deepEqual(parsePal(p.text!, { id: 'x' }).stops.length, p.stops.length);
});

test('mapa oscuro: los colores casi negros se aclaran y los demás quedan igual', () => {
  const lut = new Uint8ClampedArray([0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0]);
  liftDarkColors(lut);
  assert.deepEqual([...lut.slice(0, 3)], [DARK_MAP_MIN, DARK_MAP_MIN, DARK_MAP_MIN]);
  assert.deepEqual([...lut.slice(4, 8)], [255, 0, 0, 255]);
  assert.equal(lut[11], 0);
});
