import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarTops, marcaDe, nombreCorto, raras, ventana, type Dia365, type EstTop } from '../providers/estaciones/tops.ts';
import { salta } from '../providers/rios/ina.ts';
import { DATOS, enZona, ranking } from '../../src/inicio/tops.ts';
import type { EstacionMeteo, PuntoHist } from '../../shared/estaciones.ts';

const H = 3600_000, NOW = Date.parse('2026-12-23T18:00:00Z');
const est = (o: Partial<EstacionMeteo> = {}) => ({ id: 'smn-A', red: 'SMN', pais: 'AR', nombre: 'Junín', lon: -60, lat: -34, alt: 80, t: new Date(NOW).toISOString(), temp: 25, hum: 50, rocio: null, viento: 10, rafaga: null, lluvia: null, st: null, ...o }) as unknown as EstacionMeteo;
const horas = (n: number, te: (i: number) => number, mm: number | null = null): PuntoHist[] => Array.from({ length: n }, (_, i) => [NOW - (n - 1 - i) * H, te(i), 50, 10, i === 5 ? 60 : null, mm, null]);

test('ventana: extremas con su hora, y nada si faltan horas', () => {
  const v = ventana(horas(24, (i) => i, 1), NOW - 24 * H, NOW + 1);
  assert.deepEqual([v.max, v.min, v.amp![0], v.raf![0], v.mm], [[23, NOW], [0, NOW - 23 * H], 23, 60, [24, NOW]]);
  const c = ventana(horas(8, (i) => i, 2), NOW - 24 * H, NOW + 1);
  assert.deepEqual([c.max, c.min, c.amp], [undefined, undefined, undefined]);
  assert.deepEqual(c.mm, [16, NOW, 1], 'con huecos: fue eso o más');
});

test('raras: el sensor al sol sale; el cerro frío con su altura conocida queda', () => {
  const xs = [0, 1, 2, 3, 4].map((i) => ({ id: `n${i}`, lon: -60 + i / 10, lat: -34, alt: 100, max: 30 + i / 2, min: 15 }));
  assert.deepEqual([...raras([...xs, { id: 'sol', lon: -60, lat: -34.2, alt: 100, max: 45, min: 15 }])], ['sol']);
  assert.equal(raras([...xs, { id: 'cerro', lon: -60, lat: -34.2, alt: 3000, max: 12, min: -4 }]).size, 0);
});

test('marcas: desde cuándo no pasaba, y no se inventa un récord con poco archivo', () => {
  const d = (i: number) => new Date(NOW - (400 - i) * 24 * H).toISOString().slice(0, 10);
  const xs = Array.from({ length: 366 }, (_, i): Dia365 => [d(i), i === 200 ? 41 : 30, 10]);
  xs[365] = [d(365), 40, 10];
  assert.deepEqual(marcaDe(xs, d(365)), [{ que: 'max', v: 40, desde: d(200), dias: 165 }]);
  xs[200] = [d(200), 30, 10];
  assert.equal(marcaDe(xs, d(365))[0]!.desde, null);
  assert.deepEqual(marcaDe(xs.slice(-60), d(365)), []);
});

test('tops: períodos, Antártida aparte y el día por día', () => {
  const xs: EstTop[] = [
    { e: est({ r: { dt24: [-6, NOW] } }), ps: horas(170, (i) => 20 + (i % 24) / 2) },
    { e: est({ id: 'smn-B', nombre: 'Base Marambio', lat: -64.2, lon: -56.6, temp: -12 }), ps: horas(170, () => -12) },
    { e: est({ id: 'smn-C', nombre: 'Vieja', lat: -30, temp: 50, t: new Date(NOW - 5 * H).toISOString() }), ps: [] },
  ];
  const a = armarTops('ahora', xs, new Map(), NOW);
  assert.deepEqual(a.filas.map((f) => [f.nombre, f.zona, f.v.max?.[0]]), [['Junín', 'AR', 25], ['Base Marambio', 'AQ', -12]]);
  const s = armarTops('7d', xs, new Map(), NOW);
  assert.equal(s.dias!.length, 7);
  assert.equal(s.dias![1]!.zonas.todas!.min!.nombre, 'Junín');
  assert.equal(s.dias![1]!.zonas.AQ!.min!.v, -12);
  const anual = new Map([['smn-A', Array.from({ length: 365 }, (_, i): Dia365 => [new Date(NOW - (365 - i) * 24 * H).toISOString().slice(0, 10), i === 100 ? 39 : 28, 12])]]);
  assert.equal(armarTops('anio', xs, anual, NOW).filas[0]!.v.max![0], 39);
  assert.equal(armarTops('30d', xs, anual, NOW).filas[0]!.v.max![0], 28);
  assert.equal(armarTops('ayer', xs, anual, NOW).filas[0]!.v.max![0], 28, 'vale la extrema oficial');
});

test('nombres del INA sin la provincia repetida', () => {
  assert.equal(nombreCorto(est({ nombre: 'Granadero Gatica, Stgo.Est', lon: -62.5, lat: -28 })), 'Granadero Gatica');
  assert.equal(nombreCorto(est({ nombre: 'Quinto, Malvin Reich', lon: -65, lat: -33.6 })), 'Quinto, Malvin Reich');
});

test('ranking y zonas', () => {
  const f = (id: string, prov: string, v: number) => ({ id, nombre: id, red: 'SMN' as const, zona: 'AR' as const, prov, lon: -60, lat: -34, v: { max: [v, NOW] as [number, number], min: [v, NOW] as [number, number] } });
  const xs = [f('a', 'Chaco', 40), f('b', 'Chaco', 41), f('c', 'Salta', 39)];
  assert.deepEqual(ranking(xs, DATOS[0]!, false).map((q) => q.f.id), ['b', 'a', 'c']);
  assert.deepEqual(ranking(xs, DATOS[0]!, true).map((q) => q.f.id), ['b', 'c']);
  assert.deepEqual(ranking(xs, DATOS[1]!, false).map((q) => q.f.id), ['c', 'a', 'b']);
  const p = { lon: -60, lat: -34 };
  assert.deepEqual([enZona('todas', 'AQ', p, null), enZona('cerca', 'AR', p, { lon: -60, lat: -33 }), enZona('cerca', 'AR', p, { lon: -60, lat: -28 }), enZona('UY', 'AR', p, null)], [false, true, false, false]);
});

test('ríos: el sensor que salta no entra; una crecida de verdad sí', () => {
  assert.equal(salta([41, 41.07, 39.85, 36.11, 31.23, 28.53, 37.23, 38.25, 38]), true);
  assert.equal(salta([2.13, 5, 2.25, 1.93, 1.73, 1.69, 1.91, 1.68, 1.59]), true);
  assert.equal(salta([1.79, 1.95, 2.64, 3.52, 4, 4.25, 4.31, 4.29, 4.29]), false);
  assert.equal(salta([0.5, 0.6, 3.1, 3, 2.7, 2.3, 2, 1.8, 1.6]), false, 'sube de golpe y baja despacio');
});
