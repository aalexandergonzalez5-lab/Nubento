import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alturaTope, etiqueta, peligrosDe, proba } from '../../shared/peligros.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { SAT_GRID as g, satTemp } from '../../shared/satelite.ts';
import { zonasDe } from '../providers/goes/zona.ts';

const storm = (x: Partial<SatStorm> = {}) => ({ id: 1, lon: -60, lat: -34, minC: -70, perMin: 5, ot: null, uv: null, cool: null, motion: null, cape: null, signals: [], big: false, ...x }) as unknown as SatStorm;
const day = (x: Partial<ModelDay> = {}) => ({ cape: 2500, ship: 1.6, shear: 26, shearStorm: 26, windex: 55, fzl: 3800, lr75: 7.5, rota: 4, ...x }) as unknown as ModelDay;
const fuerte = { ot: { n: 2, minC: -78, maxDiffK: 11 }, perMin: 20, signals: ['ot', 'salto'] } as Partial<SatStorm>;

test('peligros: hacen falta las dos cosas, señales en la tormenta y ambiente en los modelos', () => {
  const p = peligrosDe(storm(fuerte), day());
  assert.deepEqual(p.granizo, { c: 3, tam: 2 });
  assert.ok(p.cmDe! >= 2 && p.cm! > p.cmDe! && p.cm! <= 6);
  assert.equal(p.rafagas.kmh, 100);
  assert.equal(p.supercelda.c, 3);
  // Sin señales, ni con el mejor ambiente llega a «alta».
  const sin = peligrosDe(storm({ perMin: 90 }), day());
  assert.deepEqual([sin.granizo.c, sin.supercelda.c], [2, 2]);
  // Con pocos rayos y la nube baja, el mismo aire no alcanza.
  assert.ok(peligrosDe(storm({ perMin: 0.5 }), day(), 9, null, { trop: 14 }).granizo.c <= 1);
  // Señales sin modelos: no se inventan ráfaga ni supercelda, y el granizo no pasa de «baja».
  const s = peligrosDe(storm(fuerte), null);
  assert.equal(s.rafagas.kmh, null);
  assert.equal(s.supercelda.c, 0);
  assert.equal(s.altura, null);
  assert.ok(s.granizo.c <= 2 && s.granizo.tam < 3);
  // Un sistema enorme no es una supercelda.
  assert.ok(peligrosDe(storm({ ...fuerte, big: true }), day()).supercelda.c <= 1);
  // Aire estable: muy baja.
  assert.equal(peligrosDe(storm({ signals: ['ot'], ot: { n: 1, minC: -70, maxDiffK: 7 } } as never), day({ ship: 0, lr75: 5.3, shear: 5, rota: 0 })).granizo.c, 0);
});

test('granizo y supercelda: lo que falta va con lo del medio, y lo que se ve la sube', () => {
  const b = { sobre: -1.5, rayos: 1.45, ship: 0.37, lapso: 6.07, cero: 4.28 };
  assert.equal(proba('granizo', {}), proba('granizo', b));
  for (const [k, v] of [['sobre', 0.5], ['rayos', 3], ['ship', 0.9], ['lapso', 7.5]] as const) assert.ok(proba('granizo', { ...b, [k]: v }) > proba('granizo', b), k);
  // El mismo tope con el 0 °C más abajo tiene más nube donde crece la piedra.
  assert.ok(proba('granizo', { ...b, cero: 3.2 }) > proba('granizo', b) && proba('granizo', { ...b, cero: 4.8 }) < proba('granizo', b));
  // En el grande, el tope pesa más.
  const sube = (q: 'granizo' | 'grande') => { const l = (p: number) => Math.log(p / (1 - p)); return l(proba(q, { ...b, sobre: 0.5 })) - l(proba(q, b)); };
  assert.ok(sube('grande') > 1.8 * sube('granizo'));
  assert.equal(proba('granizo', { ...b, lapso: 20 }), proba('granizo', { ...b, lapso: 8.29 }), 'más allá de lo probado no sigue subiendo');
  // Lento llueve más en un lugar.
  assert.ok(proba('intensa', { vel: 10 }) > proba('intensa', { vel: 60 }));
  // El giro del viento suma para supercelda.
  assert.ok(proba('supercelda', { rota: 1.8 }) > proba('supercelda', { rota: 0 }));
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
  assert.equal(etiqueta(peligrosDe(storm({ perMin: 0.5 }), null), 'granizo'), '');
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
  const ll = (kmh: number, mmh: number) => peligrosDe(storm({ perMin: 15, motion: { kmh, heading: 90 } } as never), day({ pwat: 50 }), null, null, { lluvia: { mmh, media: mmh * 0.7, ancho: 20, h1: null } }).intensa!;
  assert.ok(ll(8, 40).c >= 2);
  assert.ok(ll(8, 40).c > ll(60, 40).c && ll(60, 40).c >= ll(60, 5).c);
  assert.equal(ll(60, 5).c, 0);
  // Si ya sumó mucho en la última hora, por lo menos «media».
  assert.ok(peligrosDe(storm({ motion: { kmh: 60, heading: 90 } } as never), day(), null, null, { lluvia: { mmh: 12, media: 11, ancho: 8, h1: 45 } }).intensa!.c >= 2);
  // Sin lluvia estimada no queda en cero una tormenta con señales.
  assert.ok(peligrosDe(storm(fuerte), day({ pwat: 40 })).intensa!.c >= 1);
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

test('el aire tiene que acompañar: con SHIP casi cero, granizo y supercelda quedan en baja', async () => {
  const { dejaAmbiente } = await import('../../shared/peligros.ts');
  assert.deepEqual(dejaAmbiente(0, 6.5, 3, 30), { granizo: 1, supercelda: 1 });
  assert.deepEqual(dejaAmbiente(0.25, 6.5, 1.5, 20), { granizo: 2, supercelda: 2 });
  assert.deepEqual(dejaAmbiente(0.8, 6.5, 3, 25), { granizo: 3, supercelda: 3 });
  // Mucho granizo posible y nada de viento en altura: granizo sí, supercelda no.
  assert.deepEqual(dejaAmbiente(0.8, 7.5, 0.2, 5), { granizo: 3, supercelda: 1 });
  // Aire que se enfría rápido con la altura: alcanza con algo menos de SHIP. Sin datos, no frena.
  assert.equal(dejaAmbiente(0.15, 7.2, null, null).granizo, 2);
  assert.deepEqual(dejaAmbiente(null, null, null, null), { granizo: 3, supercelda: 3 });
});

test('una tormenta con tope, rayos seguidos, SHIP y mucho viento en altura es supercelda probable; si falta algo de eso, no por esta regla', () => {
  const s = storm({ ot: { n: 1, minC: -78, maxDiffK: 8 }, perMin: 6, signals: ['ot'] } as Partial<SatStorm>), d = { ship: 0.9, rota: 3, lr75: 6.2 };
  const c = (x: Partial<SatStorm>, y: Partial<ModelDay>) => peligrosDe({ ...s, ...x }, day({ ...d, ...y })).supercelda.c;
  assert.equal(c({}, { shear: 32, shearStorm: 32 }), 3);
  assert.ok(c({}, { shear: 19, shearStorm: 19 }) < 3);
  assert.ok(c({ ot: null, signals: [] }, { shear: 32, shearStorm: 32 }) < 3);
  assert.equal(c({}, { shear: 32, shearStorm: 32, ship: 0 }), 1);
  assert.ok(c({ big: true }, { shear: 32, shearStorm: 32 }) <= 1);
});

test('granizo: con un tope que sobresale y buen SHIP, pocos rayos no lo bajan; sin tope o sin ambiente, sí', () => {
  const de = (s: object, d: object) => peligrosDe(storm({ perMin: 1.5, signals: ['ot'], big: false, ot: { n: 1, minC: -80, maxDiffK: 9 }, ...s } as never), day({ ship: 1, shear: 30, rota: 3, lr75: 7, ...d }));
  const a = de({}, {});
  assert.deepEqual([a.granizo.c, a.granizo.tam, a.supercelda.c], [3, 2, 3]);
  assert.ok(a.ve.some((x) => /pocos rayos/.test(x)));
  assert.ok(a.cmDe! >= 3 && a.cm! >= 5.5, 'el tamaño tampoco queda corto');
  assert.ok(de({ ot: null, signals: [] }, {}).cmDe! < 3, 'sin tope claro, el de la cuenta');
  assert.equal(de({ ot: { n: 1, minC: -80, maxDiffK: 9, hace: 20 } }, {}).granizo.c, 2);
  assert.ok(de({ ot: null, signals: [] }, {}).granizo.c <= 1);
  assert.ok(de({}, { ship: 0.1, shipDia: 0.1 }).granizo.c <= 2 && de({}, { ship: 0, shipDia: 0, lr75: 5.5 }).granizo.c <= 1);
  assert.ok(de({ perMin: 0.4 }, {}).granizo.c <= 1, 'casi sin rayos no es una tormenta así');
});
