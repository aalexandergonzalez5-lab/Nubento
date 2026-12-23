import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alturaTope, etiqueta, nivel, peligrosDe } from '../../shared/peligros.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { SAT_GRID as g, satTemp } from '../../shared/satelite.ts';
import { zonasDe } from '../providers/goes/zona.ts';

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

test('lo más fuerte: un polígono con la forma del núcleo frío; dos topes pegados van juntos y uno lejos, aparte', () => {
  const ks = Array.from({ length: 255 }, (_, i) => i + 1), de = (k: number) => ks.reduce((a, b) => (Math.abs(satTemp(b) - k) < Math.abs(satTemp(a) - k) ? b : a));
  const ir = new Uint8Array(g.W * g.H).fill(de(290)), lab = new Int32Array(ir.length).fill(-1), at = (i: number, j: number) => j * g.W + i;
  for (let j = 200; j < 240; j++) for (let i = 200; i < 300; i++) (lab[at(i, j)] = 0), (ir[at(i, j)] = de(215));
  for (let i = 210; i < 217; i++) ir[at(i, 220)] = de(195);
  ir[at(280, 220)] = de(195);
  const z = zonasDe(ir, lab, 0, [at(210, 220), at(214, 220), at(280, 220)]);
  assert.equal(z.length, 2);
  const anchos = z.map((r) => Math.max(...r.map((p) => p[0])) - Math.min(...r.map((p) => p[0]))).sort((a, b) => b - a);
  assert.ok(anchos[0] > anchos[1] * 1.5, String(anchos));
  for (const r of z) assert.deepEqual(r[0], r.at(-1));
});
