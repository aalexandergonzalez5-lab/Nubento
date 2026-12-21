import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ACCESSIBLE, buildLut, colorAt, DARK_MAP_MIN, liftDarkColors, PalError, parsePal, rgbHex, toPal, viridis } from './paletas.ts';

const DIR = join(import.meta.dirname, 'paletas');
const pal = (f: string) => parsePal(readFileSync(join(DIR, f), 'utf8'), { id: f });

test('todas las paletas incluidas se leen y tienen familia', () => {
  const fam = Object.fromEntries(readdirSync(DIR).map((f) => [f, pal(f).family]));
  assert.deepEqual(fam, {
    'base-reflectivity.pal': 'z',
    'gr2analyst.pal': 'z',
    'ncei.pal': 'z',
    'radaromega.pal': 'z',
    'sambv.pal': 'v',
    'smn-scaledef.pal': 'z',
    'sparkradar-concept1.pal': 'z',
    'wdt-cu-zdr.pal': 'zdr',
    'stony-brook-zdr.pal': 'zdr',
    'nws-omaha-zdr.pal': 'zdr',
    'casa-wdssii-zdr.pal': 'zdr',
    'samzdr.pal': 'zdr',
    'gr2analyst-bv.pal': 'v',
    'srradarloops-srv.pal': 'v',
    'experimental-bv.pal': 'v',
    'vortex-velo.pal': 'v',
    'vortex-srv-kts.pal': 'v',
    'correct-ms-bv.pal': 'v',
    'nws-velo.pal': 'v',
  });
});

test('GR2Analyst: degradé con segundo color, nada por debajo del primer valor, último color arriba', () => {
  const p = pal('gr2analyst.pal');
  assert.equal(colorAt(p.stops, 9.9), null);
  assert.deepEqual(colorAt(p.stops, 10), [164, 164, 255, 255]);
  // De 10 a 20 va de (164,164,255) a (100,100,192): a mitad de camino.
  assert.deepEqual(colorAt(p.stops, 15), [132, 132, 224, 255]);
  assert.deepEqual(colorAt(p.stops, 85), [128, 128, 128, 255]);
});

test('SolidColor: color fijo en todo el tramo (SMNscaledef)', () => {
  const p = pal('smn-scaledef.pal');
  assert.deepEqual(colorAt(p.stops, 17), [43, 176, 218, 255]);
  assert.deepEqual(colorAt(p.stops, 17.9), [43, 176, 218, 255]);
  assert.deepEqual(colorAt(p.stops, 18), [75, 220, 50, 255]);
});

test('transparencia de Color4/SolidColor4 (NCEI: 0 a 5 dBZ no se pinta)', () => {
  const p = pal('ncei.pal');
  assert.equal(colorAt(p.stops, 2)![3], 0);
  assert.deepEqual(colorAt(p.stops, 52), [255, 0, 0, 255]);
});

test('velocidad en mph (SamBV): Scale convierte m/s a las unidades de la paleta', () => {
  const p = pal('sambv.pal');
  assert.equal(p.scale, 2.23694);
  assert.equal(p.units, 'mph');
  // 10 m/s = 22,4 mph: entre 10 mph (105,0,0 → 242,1,6) y 40 mph.
  const c = colorAt(p.stops, 10 * p.scale)!;
  assert.equal(c[0], Math.round(105 + (242 - 105) * ((22.3694 - 10) / 30)));
  // Negativos (se acerca) ordenados aunque el archivo los liste al final.
  assert.ok(p.stops[0].v < 0);
});

test('ZDR (WDT): por encima de 7 dB es transparente', () => {
  const p = pal('wdt-cu-zdr.pal');
  assert.equal(colorAt(p.stops, 7.5)![3], 0);
  assert.deepEqual(colorAt(p.stops, 1.6), [42, 255, 49, 255]);
});

test('errores claros: producto no soportado, líneas rotas, sin colores', () => {
  assert.throws(() => parsePal('Product: CC\nColor: 0 1 2 3\nColor: 1 1 2 3', { id: 'x' }), PalError);
  assert.throws(() => parsePal('Product: BR\nColor: 10 255', { id: 'x' }), /mal formada/);
  assert.throws(() => parsePal('Product: BR\nColor: 10 1 2 3', { id: 'x' }), /al menos dos/);
  assert.throws(() => parsePal('Color: 10 1 2 3\nColor: 20 1 2 3', { id: 'x' }), /Product/);
  assert.equal(parsePal('Color: 10 1 2 3\nColor: 20 1 2 3', { id: 'x', family: 'zdr' }).family, 'zdr');
});

test('exportar e importar da la misma paleta', () => {
  for (const f of ['sambv.pal', 'ncei.pal', 'gr2analyst.pal', 'wdt-cu-zdr.pal']) {
    const p = pal(f);
    const q = parsePal(toPal(p), { id: 'copia' });
    assert.deepEqual(q.stops, p.stops, f);
    assert.equal(q.scale, p.scale, f);
    assert.equal(q.family, p.family, f);
  }
});

test('tabla para pintar: un color por escalón, transparente donde la paleta no pinta', () => {
  const p = pal('gr2analyst.pal');
  const lut = buildLut(p, -30, 70, 256);
  assert.equal(lut.length, 256 * 4);
  assert.equal(lut[3], 0, '-30 dBZ: sin color');
  const i = Math.round(((40 - -30) / 100) * 255);
  assert.equal(lut[i * 4 + 3], 255, '40 dBZ: pintado');
});

test('paletas para daltonismo: viridis va de violeta oscuro a amarillo y hay una por familia', () => {
  // Viridis original: #440154 → #fde725. La aproximación polinómica difiere en unos pocos niveles.
  const near = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]) <= 6);
  assert.ok(near(viridis(0), [0x44, 0x01, 0x54]), rgbHex(viridis(0)));
  assert.ok(near(viridis(1), [0xfd, 0xe7, 0x25]), rgbHex(viridis(1)));
  assert.deepEqual([...new Set(ACCESSIBLE.map((p) => p.family))].sort(), ['acc', 'hdr', 'rot', 'rr', 'v', 'z', 'zdr']);
  for (const p of ACCESSIBLE) assert.deepEqual(parsePal(p.text!, { id: 'x' }).stops.length, p.stops.length);
});

test('mapa oscuro: los colores casi negros se aclaran y los demás quedan igual', () => {
  const lut = new Uint8ClampedArray([0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0]);
  liftDarkColors(lut);
  assert.deepEqual([...lut.slice(0, 3)], [DARK_MAP_MIN, DARK_MAP_MIN, DARK_MAP_MIN]);
  assert.deepEqual([...lut.slice(4, 8)], [255, 0, 0, 255]);
  assert.equal(lut[11], 0);
});
