import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAT_PALETTES } from './paletas-sat.ts';
import { palettesFor } from './paletas-store.ts';
import { ACCESSIBLE, colorAt, colorDe, DARK_MAP_MIN, enEscala, ESCALA, FAMILIAS, liftDarkColors, MAS_LLUVIA, NUBENTO_PALETTES, PalError, parsePal, posEscala, rgbHex, toPal, viridis } from './paletas.ts';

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
  for (const p of [parsePal(EJEMPLO, { id: 'x' }), ...NUBENTO_PALETTES, ...ACCESSIBLE, ...MAS_LLUVIA, ...SAT_PALETTES]) {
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

test('satélite: muchas paletas, sin nombres repetidos, y lo más frío que el primer valor sigue con color', () => {
  assert.ok(palettesFor('ir').length >= 15);
  assert.equal(palettesFor('ir')[0].id, 'nb-ir');
  for (const f of FAMILIAS) {
    const p = palettesFor(f);
    assert.ok(p.length >= 5, f);
    assert.equal(new Set(p.map((x) => x.id)).size, p.length, f);
    assert.equal(new Set(p.map((x) => x.name)).size, p.length, f);
  }
  for (const p of SAT_PALETTES) {
    assert.ok(p.stops.every((s, i) => !i || s.v > p.stops[i - 1].v), p.id);
    assert.deepEqual(colorDe(p, -130), colorDe(p, p.stops[0].v), p.id);
    assert.equal(colorDe(p, -70)![3], 255, p.id);
    // El suelo cálido no tapa el mapa.
    if (p.family === 'ir') assert.equal(colorDe(p, 25)![3], 0, p.id);
  }
});

test('escala: pareja en el satélite (cálido a la izquierda) y logarítmica en la lluvia', () => {
  for (const f of FAMILIAS) for (const t of [0, 0.3, 1]) assert.ok(Math.abs(posEscala(f, ESCALA[f].range, enEscala(f, ESCALA[f].range, t)) - t) < 1e-9);
  assert.ok(posEscala('ir', ESCALA.ir.range, -20) < posEscala('ir', ESCALA.ir.range, -70));
});

test('importar una paleta del satélite: en °C sí, en kelvin avisa', () => {
  const t = 'Units: C\nColor: -80 255 0 0\nColor: -30 0 0 255';
  assert.equal(parsePal(`Product: IR\n${t}`, { id: 'x' }).family, 'ir');
  assert.equal(parsePal(`Product: WV\n${t}`, { id: 'x' }).family, 'wv');
  assert.throws(() => parsePal('Product: IR\nUnits: K\nColor: 200 1 2 3\nColor: 250 1 2 3', { id: 'x' }), /°C/);
});
