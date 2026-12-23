import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAT_GRID as g, satTemp } from '../../shared/satelite.ts';
import { claseDe, comoEs, peligrosDe, piedraDe } from '../../shared/peligros.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import { porNucleo, type SatStorm } from '../../shared/tormentas-sat.ts';
import { partesDe, type PartesDatos } from '../providers/goes/partes.ts';
import { nucleosDe } from '../nucleos.ts';

const code = (k: number) => Array.from({ length: 255 }, (_, i) => i + 1).reduce((a, b) => (Math.abs(satTemp(b) - k) < Math.abs(satTemp(a) - k) ? b : a));
const ir = new Uint8Array(g.W * g.H).fill(code(210)), lab = new Int32Array(g.W * g.H);
const madre = { id: 7, lon: -58.5, lat: -30.6, cx: -59, cy: -31, areaKm2: 850_000, minC: -84, flashes10: 9000, perMin: 900, rates: null, jump: null, jumpOk: false, ot: { n: 6, minC: -84, maxDiffK: 21 }, uv: null, mega: null, cool: null, motion: null, ageMin: 120, cape: null, place: 'Federación, Entre Ríos', hull: [[-66, -26], [-53, -26], [-53, -38], [-66, -38]], signals: ['ot'], big: true } as SatStorm;
const tope = (lon: number, lat: number, dif = 10) => ({ lon, lat, btK: 200, anvilK: 200 + dif, uv: null }) as never;
const este = { kmh: 60, heading: 90 };
const celda = (lon: number, lat: number, perMin: number) => ({ lon, lat, r: 15, perMin, motion: este });
const datos = (x: Partial<PartesDatos> = {}): PartesDatos => ({ celdas: [celda(-60.7, -31.6, 45), celda(-58.5, -30.6, 20)], topes: [], topesAntes: [], rayos: [], completos: true, scan: 1e12, ir, lab, c: 0, previa: null, lugar: (lon) => (lon < -60 ? 'Santa Fe, Santa Fe' : 'Federación, Entre Ríos'), ...x });
const dia = { cape: 3000, ship: 1.2, shear: 26, shearStorm: 26, windex: 40, fzl: 4000 } as unknown as ModelDay;

test('un sistema enorme se abre en núcleos: cada uno con su lugar y solo con los topes que tiene cerca', () => {
  const ps = partesDe(madre, datos({ topes: [tope(-60.75, -31.62, 11)] }));
  assert.deepEqual(ps.map((p) => [p.place, p.signals, p.de]), [['Santa Fe, Santa Fe', ['ot'], 7], ['Federación, Entre Ríos', [], 7]]);
  assert.equal(new Set(ps.map((p) => p.id)).size, 2);
  assert.ok(ps.every((p) => p.zonas?.length === 1 && !p.big));
  const p = peligrosDe(ps[0], dia);
  assert.equal(p.granizo.c, 3);
  assert.deepEqual(porNucleo([{ ...madre, partes: ps }]).length, 2);
  assert.deepEqual(porNucleo([madre]), [madre]);
});

test('una tormenta sola no se parte, y un tope lejos de los rayos no se pierde', () => {
  assert.deepEqual(partesDe({ ...madre, big: false, lon: -60.6, lat: -31.6 }, datos({ celdas: [celda(-60.7, -31.6, 45)] })), []);
  // El punto más frío está lejos (el yunque): la tormenta va donde están los rayos.
  assert.deepEqual(partesDe({ ...madre, big: false }, datos({ celdas: [celda(-60.7, -31.6, 45)] })).map((p) => p.lon), [-60.7]);
  // Se sabe que ahí no cayó ningún rayo mientras el resto no para: ese tope no es otra tormenta.
  const rayos = [{ lon: -60.7, lat: -31.6, t: 1e12 - 1000 }];
  assert.equal(partesDe(madre, datos({ rayos, topes: [tope(-64, -34)] })).length, 2);
  assert.equal(partesDe(madre, datos({ topes: [tope(-64, -34)] })).length, 3);
});

test('un tope de hace 20 minutos vale si está donde estaba el núcleo; con tres imágenes, la corriente se mantiene', () => {
  // A 60 km/h, hace 20 minutos estaba 20 km al oeste.
  const lon = -60.7 - 20 / (111.32 * Math.cos((31.6 * Math.PI) / 180));
  const [a] = partesDe(madre, datos({ topesAntes: [{ min: 20, tops: [tope(lon, -31.6)] }] }));
  assert.deepEqual([a.signals, a.ot?.hace, a.ot?.veces], [['ot'], 20, 1]);
  assert.deepEqual(partesDe(madre, datos({ topesAntes: [{ min: 30, tops: [tope(-61, -31.6)] }] }))[0].signals, []);
  const [b] = partesDe(madre, datos({ topes: [tope(-60.7, -31.6)], topesAntes: [10, 20].map((min) => ({ min, tops: [tope(-60.7 - 0.105 * (min / 10), -31.6)] })) }));
  assert.equal(b.ot?.veces, 3);
  assert.match(peligrosDe(b, dia).ve.join(), /se mantiene/);
});

test('las notificaciones usan las señales del núcleo con los rayos de ahora', () => {
  const partes = partesDe(madre, datos({ topes: [tope(-60.75, -31.62, 11)] }));
  const [n] = nucleosDe([{ ...madre, partes }], [celda(-60.6, -31.6, 50)], (s) => peligrosDe(s, dia));
  assert.deepEqual([n.id, n.perMin, n.pel.granizo.c, n.clase], [7, 50, 3, claseDe(partes[0], peligrosDe(partes[0], dia))]);
});

test('tamaño: crece con los rayos, la altura y el aire; no se va de lo que hubo en las tormentas medidas', () => {
  const de = (x: object) => piedraDe({ sobre: -1, rayos: 1.4, ship: 0.6, lapso: 6.5, ...x }), [a, b] = de({});
  assert.ok(a < b && de({ rayos: 3 })[0] > a && de({ sobre: 1 })[1] > b && de({ ship: 0.9 })[1] > b);
  assert.deepEqual(de({ ship: 9, rayos: 99, sobre: 20, lapso: 30 }), de({ ship: 0.91, rayos: 3.63, sobre: 0.9, lapso: 8.29 }));
  assert.ok(piedraDe({}).every((x) => x > 0.3 && x < 3), 'sin datos, lo de una tormenta común');
  assert.equal(comoEs(5), 'como un huevo');
});

test('granizo «alta» pide señales y ambiente', () => {
  const s = (perMin: number) => ({ ...madre, big: false, perMin, ot: null, uv: null, signals: [] }) as SatStorm;
  assert.equal(peligrosDe(s(60), dia).granizo.c, 2);
});

test('dos zonas de rayos vecinas con el mismo tope son una sola tormenta; con topes distintos, dos', () => {
  const celdas = [celda(-60.7, -31.6, 24), celda(-60.38, -31.6, 21)], t = tope(-60.54, -31.6);
  const ps = partesDe(madre, datos({ celdas, topes: [t] }));
  assert.equal(ps.length, 1);
  assert.ok(Math.abs(ps[0].lon + 60.55) < 0.02);
  assert.equal(partesDe(madre, datos({ celdas, topes: [tope(-60.85, -31.6), tope(-60.2, -31.6)] })).length, 2);
});
