import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cercano, cuadrosDe, hhmm, spaced, ventana } from './logic.ts';

const frame = (h: string) => ({ id: h, time: `2026-12-16T${h}:00Z`, v: 1 });

test('cuadros: ordenados y solo los de la ventana elegida', () => {
  const fs = ['21:20', '20:00', '21:10', '21:00'].map(frame);
  const hh = (m: number) => cuadrosDe(fs, m).map((c) => c.f!.id);
  assert.deepEqual(hh(20), ['21:00', '21:10', '21:20']);
  assert.deepEqual(hh(0), ['21:20']);
  assert.deepEqual(cuadrosDe([], 60), []);
  // Donde falta la lluvia van las horas de las nubes; la más nueva la marca la lluvia.
  const T = (h: string) => Date.parse(`2026-12-16T${h}Z`), nubes = ['20:50:20', '21:00:20', '21:10:20', '21:30:20'].map(T);
  assert.deepEqual(cuadrosDe(fs, 40, nubes).map((c) => [new Date(c.time).toISOString().slice(11, 16), !!c.f]), [['20:50', false], ['21:00', true], ['21:10', true], ['21:20', true]]);
  assert.equal(cuadrosDe([], 60, nubes).length, 4);
});

test('ventana de cuadros cargados: alrededor, o hacia adelante dando la vuelta', () => {
  const s = [0, 1, 2, 3, 4, 5];
  assert.deepEqual(ventana(s, 0, 3, false), [0, 1, 2]);
  assert.deepEqual(ventana(s, 3, 3, false), [2, 3, 4]);
  assert.deepEqual(ventana(s, 5, 3, false), [3, 4, 5]);
  assert.deepEqual(ventana(s, 4, 3, true), [4, 5, 0]);
  assert.equal(ventana(s, 2, 100, true).length, 6);
});

test('el cuadro más cercano a una hora, con tope', () => {
  const l = [{ time: 0 }, { time: 600 }];
  assert.equal(cercano(l, 400, 1000), l[1]);
  assert.equal(cercano(l, 5000, 1000), null);
});

test('hora en formato de 24 h, hora argentina', () => {
  assert.equal(hhmm(Date.parse('2026-12-16T21:57:00Z')), '18:57');
});

test('etiquetas de la escala: se saltean las que se pisarían', () => {
  // Escala larga (−30..70): "fuerte" queda pegada a "moderada" y se omite; las de los extremos quedan.
  const words = [{ at: 15, text: 'débil' }, { at: 35, text: 'moderada' }, { at: 50, text: 'fuerte' }, { at: 62, text: 'granizo?' }];
  const pos = (w: { at: number }) => w.at + 30;
  assert.deepEqual(spaced(words, pos, (w) => w.text.length).map((w) => w.text), ['débil', 'moderada', 'granizo?']);
  // Con el filtro (10..70) hay lugar para todas.
  assert.equal(spaced(words, (w) => ((w.at - 10) / 60) * 100, (w) => w.text.length).length, 4);
});
