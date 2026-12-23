import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rrCode } from '../../shared/lluvia.ts';
import { SAT_BORDE, satCode } from '../../shared/satelite.ts';
import { SAT_PALETTES } from './paletas-sat.ts';
import { lutDe, lutNoche, lutTemp, pintar, pintarFoto, pintarTemp } from './pintar.ts';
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

test('temperatura: el doble de puntos, parejo donde es parejo, sin escalones en un degradé y transparente sin dato', () => {
  const lut = lutTemp(SAT_PALETTES[0], false), S = 8, W = S + 2 * SAT_BORDE;
  const cod = satCode(273.15 - 59), liso = pintarTemp(new Uint8Array(W * W).fill(cod), W, lut, true);
  assert.deepEqual([liso.w, liso.h], [16, 16]);
  const uno = [...liso.data.slice(0, 4)];
  for (let i = 0; i < 256; i++) assert.deepEqual([...liso.data.slice(i * 4, i * 4 + 4)], uno);
  assert.ok(Math.abs(uno[1] - 225) < 8 && uno[0] > 240, uno.join());
  // Un paso de un código por celda: al doble de puntos, medio código por punto.
  const gris = new Uint8ClampedArray(lut.length).map((_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4) / 8));
  const deg = pintarTemp(new Uint8Array(W * W).map((_, i) => 100 + (i % W) * 4), W, gris, true);
  for (let x = 1; x < 16; x++) assert.equal(deg.data[x * 4] - deg.data[(x - 1) * 4], 2);
  assert.ok(pintarTemp(new Uint8Array(W * W), W, lut, true).data.every((v) => v === 0));
  assert.equal(pintarTemp(new Uint8Array(W * W).fill(cod), W, lut, false).w, S);
});

test('foto + infrarrojo: de noche, el infrarrojo solo; de día, lo frío con color y lo cálido como en la foto', () => {
  const lut = lutTemp(SAT_PALETTES[0], false), frio = satCode(273.15 - 70), calido = satCode(280);
  const px = (t: number, b: number, dia: number, modo: 'foto' | 'combo', l = lut) => [...pintarFoto(new Uint8Array([t, b, dia]), 1, l, modo).data];
  assert.deepEqual(px(frio, 0, 0, 'combo'), [...lut.slice(frio * 32, frio * 32 + 4)]);
  const f = px(frio, 230, 255, 'combo'), c = px(calido, 230, 255, 'combo');
  assert.ok(f[0] > f[2] + 80, f.join());
  assert.ok(Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) < 20, c.join());
  // El suelo, transparente.
  assert.equal(px(calido, 60, 255, 'foto', lutNoche(false))[3], 0);
});

test('lo que no es lluvia usa su paleta, y no se mezcla con la de al lado', () => {
  const lut = new Uint8ClampedArray(6 * 1024);
  for (let t = 0; t < 6; t++) for (let c = 2; c < 256; c++) lut.set([t * 40, c, 0, 255], (t * 256 + c) * 4);
  const r = pintar(new Uint8Array([30, 30]), 2, 1, lut, true, new Uint8Array([0, 3])).data;
  assert.deepEqual([r[0], r[4], r[8], r[12]], [0, 0, 120, 120]);
});
