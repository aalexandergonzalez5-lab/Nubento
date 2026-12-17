import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RadarFrame, RadarSite } from '../../shared/radar.ts';
import { buildSlots, slotWindow, circle, dbzWords, hhmm, radarsInView, spaced } from './logic.ts';

const site = (code: string, lat: number, lon: number): RadarSite => ({
  code, name: code, lat, lon, rangeKm: 240, extent: [lon - 2.7, lat - 2.2, lon + 2.7, lat + 2.2],
});
const frame = (radar: string, hhmm: string, vol = '01', id = Math.random()): RadarFrame => ({
  id, radar, time: `2026-12-16T${hhmm}:00Z`, bbox: [0, 0, 1, 1], min: 11, max: 40, vol,
});

test('radares en la vista: solo los que la tocan, del más cercano al más lejano', () => {
  const rs = [site('LEJOS', -24, -60), site('A', -36.2, -66.9), site('B', -38.7, -62.2)];
  assert.deepEqual(radarsInView(rs, [-67, -38, -63, -36], 8), ['A', 'B']);
  assert.deepEqual(radarsInView(rs, [-67, -38, -63, -36], 1), ['A']);
});

test('cuadros: cada radar aporta su último barrido hasta esa hora', () => {
  const fs = [frame('A', '21:00'), frame('A', '21:10'), frame('A', '21:20'), frame('B', '21:04'), frame('B', '21:14')];
  const s = buildSlots(fs, { minutes: 20 });
  assert.deepEqual(s.map((x) => new Date(x.time).toISOString().slice(11, 16)), ['21:00', '21:10', '21:20']);
  assert.deepEqual(s[2].frames.map((f) => f.time.slice(11, 16)).sort(), ['21:14', '21:20']);
  assert.deepEqual(s[0].frames.map((f) => f.time.slice(11, 16)), ['21:00'], 'B todavía no tenía barrido a las 21:00');
});

test('cuadros: un barrido demasiado viejo no se muestra', () => {
  const s = buildSlots([frame('A', '20:00'), frame('B', '21:20')], { minutes: 0, toleranceMin: 15 });
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].frames.map((f) => f.radar), ['B']);
});

test('cuadros: con dos volúmenes a la misma hora se prefiere el 01', () => {
  const s = buildSlots([frame('A', '21:10', '02', 2), frame('A', '21:10', '01', 1)], { minutes: 0 });
  assert.equal(s[0].frames[0].id, 1);
});

test('ventana de capas: alrededor del actual, o hacia adelante dando la vuelta al reproducir', () => {
  const fs = ['21:00', '21:10', '21:20', '21:30', '21:40', '21:50'].flatMap((t) => [frame('A', t), frame('B', t)]);
  const s = buildSlots(fs, { minutes: 50 });
  assert.equal(s.length, 6);
  const hh = (w: ReturnType<typeof slotWindow>) => w.map((x) => hhmm(x.time)).join(' ');
  // 2 radares, 6 capas: 3 cuadros.
  assert.equal(hh(slotWindow(s, 0, 6, false)), hh(s.slice(0, 3)));
  assert.equal(hh(slotWindow(s, 3, 6, false)), hh(s.slice(2, 5)));
  assert.equal(hh(slotWindow(s, 5, 6, false)), hh(s.slice(3, 6)));
  assert.equal(hh(slotWindow(s, 4, 6, true)), hh([s[4], s[5], s[0]]));
  assert.equal(slotWindow(s, 2, 100, true).length, 6);
});

test('palabras para dBZ y círculo de alcance', () => {
  assert.equal(dbzWords(62), 'muy intensa, posible granizo');
  assert.equal(dbzWords(25), 'lluvia débil a moderada');
  const c = circle(-36, -61, 240);
  assert.equal(c.length, 65);
  assert.deepEqual(c[0], c.at(-1));
  assert.ok(Math.abs(c[0][1] - (-36 + 240 / 111.32)) < 1e-9);
});

test('hora en formato de 24 h, hora argentina', () => {
  assert.equal(hhmm(Date.parse('2026-12-16T21:57:00Z')), '18:57');
});

test('etiquetas de la escala: se saltean las que se pisarían', () => {
  // dBZ sin filtrar (−30..70): "fuerte" queda pegada a "moderada" y se omite; las de los extremos quedan.
  const words = [{ at: 15, text: 'débil' }, { at: 35, text: 'moderada' }, { at: 50, text: 'fuerte' }, { at: 62, text: 'granizo?' }];
  const pos = (w: { at: number }) => w.at + 30;
  assert.deepEqual(spaced(words, pos, (w) => w.text.length).map((w) => w.text), ['débil', 'moderada', 'granizo?']);
  // Con el filtro (10..70) hay lugar para todas.
  assert.equal(spaced(words, (w) => ((w.at - 10) / 60) * 100, (w) => w.text.length).length, 4);
});
