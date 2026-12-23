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
  assert.deepEqual([nivel(1, 5), nivel(2, 2), nivel(3, 2)], [1, 2, 3], 'el aire solo no la sube: hacen falta señales');
});

test('supercelda por satélite: el giro del viento suma aunque falte algo de energía; sin señales no alcanza', () => {
  const flojo = { cape: 800, shear: 19, shearStorm: 0 };
  assert.equal(peligrosDe(storm(fuerte), day(flojo)).supercelda.c, 0);
  assert.ok(peligrosDe(storm(fuerte), day({ ...flojo, rotaDia: 3 })).supercelda.c >= 2);
  assert.ok(peligrosDe(storm({ signals: [] } as never), day({ ...flojo, rotaDia: 9 })).supercelda.c <= 1);
  // Que el índice sea bajo no le saca nada a una tormenta que se está viendo.
  assert.equal(peligrosDe(storm(fuerte), day({ rotaDia: 0 })).supercelda.c, peligrosDe(storm(fuerte), day()).supercelda.c);
});

test('altura del tope: proporcional hasta la tropopausa y 1 km más cada 8 K por encima', () => {
  assert.equal(alturaTope(205, 14000, 205, 7000), 14);
  assert.equal(alturaTope(197, 14000, 205, 7000), 15);
  assert.equal(alturaTope(253.15, 14000, 205, 7000), 7);
  assert.equal(alturaTope(200, NaN, 205, 7000), null);
});

test('etiqueta: en palabras, con el tamaño posible, y nada si no hay nada', () => {
  const p = peligrosDe(storm(fuerte), day(), 15.234);
  assert.equal(etiqueta(p, 'granizo'), 'Prob. de granizo: alta');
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

const V = { mu: 10, mv: 0, cu: 20, cv: 0, v5: 25, h3: 100, wi: 50 };
test('desvío: a la izquierda del viento cuenta para supercelda; a la derecha, no; y no si va todo el sistema', async () => {
  const { desvio } = await import('../../shared/peligros.ts');
  const m = (u: number, v: number) => ({ kmh: Math.hypot(u, v) * 3.6, heading: (Math.atan2(u, v) * 180) / Math.PI });
  // Viento y cortante hacia el este: la izquierda es el norte.
  assert.ok(Math.abs(desvio(m(10, 7.5), V)! - 7.5) < 0.01);
  assert.ok(desvio(m(10, -7.5), V)! < 0);
  assert.equal(desvio(m(25, 7.5), V), null);
  assert.equal(desvio(null, V), null);
  const ve = (o: object) => peligrosDe(storm({ ...fuerte, ...o } as never), day(), null, null, { viento: V }).ve.some((x) => /izquierda/.test(x));
  assert.equal(ve({ motion: m(10, 7.5) }), true);
  assert.equal(ve({ motion: m(10, 7.5), resto: m(10, 6) }), false);
  assert.equal(ve({ motion: m(10, 7.5), prestado: true }), false);
});

test('rayos según el viento, ráfagas con viento de altura y lluvia intensa', async () => {
  const { electricoEn, dejaria } = await import('../../shared/peligros.ts');
  assert.deepEqual([electricoEn(12, false, 21), electricoEn(12, false, 5), electricoEn(20, false, null), electricoEn(45, false, 5)], [1, 0, 1, 2]);
  // La ficha da un rango: lo más común y hasta cuánto. Más viento en altura lo sube.
  const r = (n: object) => peligrosDe(storm(fuerte), day({ windex: 50 }), null, null, n);
  assert.ok(r({ viento: { ...V, wi: 50, mu: 25, mv: 0 } }).viento! > r({ viento: { ...V, wi: 50, mu: 3, mv: 0 } }).viento!);
  assert.ok(r({}).vientoDe! < r({}).viento!);
  // 30 mm/h en una zona de 20 km que va a 10 km/h: 2 horas.
  assert.equal(dejaria({ mmh: 40, media: 30, ancho: 20, h1: null }, 10), 60);
  const ll = (kmh: number, mmh: number) => peligrosDe(storm({ motion: { kmh, heading: 90 } } as never), day({ pwat: 50 }), null, null, { lluvia: { mmh, media: mmh * 0.7, ancho: 20, h1: null } }).intensa!;
  assert.equal(ll(8, 40).c, 3);
  assert.equal(ll(60, 27).c, 2);
  assert.equal(ll(60, 5).c, 1);
  // Sin lluvia estimada no queda en cero una tormenta con señales.
  assert.ok(peligrosDe(storm(fuerte), day({ pwat: 40 })).intensa!.c >= 2);
});

test('ráfaga: más con la nube más alta, más rayos y aire que puede caer; lo que falta no la cambia', async () => {
  const { rafagaDe, RAFAGA_PROB } = await import('../../shared/peligros.ts');
  const m = rafagaDe(16, 8.2, -3.4, 5);
  assert.deepEqual(rafagaDe(null, null, null, 5), m);
  for (const x of [rafagaDe(30, 8.2, -3.4, 5), rafagaDe(16, 20, -3.4, 5), rafagaDe(16, 8.2, 1, 5), rafagaDe(16, 8.2, -3.4, 30)]) assert.ok(x[1] > m[1] && x[0] >= m[0]);
  // Una tormenta común no sale con ráfagas extremas, aunque el aire tenga un techo alto.
  assert.ok(rafagaDe(28, 10, -4, 2)[1] < RAFAGA_PROB[2]);
  assert.ok(rafagaDe(30, 15, 1.5, 25)[1] >= RAFAGA_PROB[2]);
});

test('ráfaga: una nube de frente casi sin rayos no sale con probabilidad alta aunque sople mucho en altura', () => {
  const n = { viento: { ...V, wi: 20, mu: 40, mv: 0 } };
  const p = peligrosDe(storm({ perMin: 0.1, minC: -52 }), day(), null, null, n);
  assert.ok(p.rafagas.c <= 1 && p.viento! <= 70, `${p.rafagas.c} ${p.viento}`);
  assert.ok(peligrosDe(storm({ ...fuerte, perMin: 20 }), day(), null, null, n).rafagas.c >= 2);
});
