import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alturaTope, etiqueta, nivel, peligrosDe } from '../../shared/peligros.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { pintarAmbiente } from '../peligros.ts';
import { decodePngRgba } from '../png.ts';
import { N, cellOf } from '../providers/modelos/region.ts';

const storm = (x: Partial<SatStorm> = {}) => ({ id: 1, lon: -60, lat: -34, minC: -70, perMin: 5, ot: null, uv: null, cool: null, motion: null, cape: null, signals: [], big: false, ...x }) as unknown as SatStorm;
const day = (x: Partial<ModelDay> = {}) => ({ cape: 2500, ship: 1.6, shear: 26, shearStorm: 26, windex: 55, fzl: 3800, ...x }) as unknown as ModelDay;
const fuerte = { ot: { n: 2, minC: -78, maxDiffK: 11 }, signals: ['ot', 'salto'] } as Partial<SatStorm>;

test('peligros: hacen falta las dos cosas, señales en la tormenta y ambiente en los modelos', () => {
  const p = peligrosDe(storm(fuerte), day());
  assert.deepEqual(p.granizo, { c: 3, tam: 3 });
  assert.equal(p.rafagas.c, 2);
  assert.equal(p.rafagas.kmh, 100);
  assert.equal(p.supercelda.c, 2);
  // Sin señales, el mejor ambiente no pasa de «baja», y nunca con tamaño grande.
  assert.deepEqual(peligrosDe(storm(), day()).granizo, { c: 1, tam: 1 });
  // Señales sin modelos: no se inventan tamaño, ráfaga ni supercelda.
  const s = peligrosDe(storm(fuerte), null);
  assert.equal(s.granizo.tam, 1);
  assert.equal(s.rafagas.kmh, null);
  assert.equal(s.supercelda.c, 0);
  assert.equal(s.altura, null);
  // Un sistema enorme no es una supercelda.
  assert.ok(peligrosDe(storm({ ...fuerte, big: true }), day()).supercelda.c <= 1);
  // Poca energía y aire cálido muy profundo: baja.
  assert.ok(peligrosDe(storm({ signals: ['ot'], ot: { n: 1, minC: -70, maxDiffK: 7 } } as never), day({ ship: 0, cape: 100, shear: 5, shearStorm: 0, fzl: 5000 })).granizo.c === 0);
  assert.equal(nivel(0, 3), 1);
  assert.equal(nivel(1, 5), 2);
});

test('tornado por satélite: nunca más que la supercelda, y solo se escribe si es favorable', () => {
  const p = peligrosDe(storm(fuerte), day({ stp: 1.4 }));
  assert.equal(p.tornado!.c, 2);
  assert.equal(etiqueta(p, 'tornado'), 'Tornado: ambiente favorable');
  assert.equal(etiqueta(peligrosDe(storm(fuerte), day({ stp: 0.6 })), 'tornado'), '');
  assert.equal(peligrosDe(storm(fuerte), day({ stp: 4, shear: 5, shearStorm: 5 })).tornado!.c, 0);
  assert.equal(peligrosDe(storm(fuerte), null).tornado!.c, 0);
});

test('altura del tope: proporcional hasta la tropopausa y 1 km más cada 8 K por encima', () => {
  assert.equal(alturaTope(205, 14000, 205, 7000), 14);
  assert.equal(alturaTope(197, 14000, 205, 7000), 15);
  assert.equal(alturaTope(253.15, 14000, 205, 7000), 7);
  assert.equal(alturaTope(200, NaN, 205, 7000), null);
});

test('etiqueta: en palabras, con el tamaño posible, y nada si no hay nada', () => {
  const p = peligrosDe(storm(fuerte), day(), 15.234);
  assert.equal(etiqueta(p, 'granizo'), 'Granizo: alta');
  assert.equal(etiqueta(p, 'altura'), 'Tope a 15,2 km');
  assert.equal(etiqueta(peligrosDe(storm(), null), 'granizo'), '');
  assert.equal(etiqueta(null, 'granizo'), '');
});

test('imagen del ambiente: transparente donde no hay nada, en su lugar donde sí', () => {
  const v = new Float32Array(N).fill(NaN);
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) v[cellOf(-60 + a * 0.25, -34 + b * 0.25)] = 3;
  const im = decodePngRgba(pintarAmbiente(v, 'granizo'))!;
  const y = (l: number) => Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360));
  const alfa = (lon: number, lat: number) => im.rgba[(Math.floor(((y(-15) - y(lat)) / (y(-15) - y(-60))) * im.height) * im.width + Math.floor(((lon + 80) / 35) * im.width)) * 4 + 3];
  assert.ok(alfa(-60, -34) > 100);
  assert.equal(alfa(-60, -37), 0);
  assert.equal(alfa(-63, -34), 0);
});
