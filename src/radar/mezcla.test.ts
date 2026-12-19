import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixWord, noiseReasons, satHeadline, stormClass, type PointCtx } from './mezcla.ts';

const base: PointCtx = { frame: 'x', tC: -40, rr: null, tipo: 'lluvia', rayos: { n: 0, windowMin: 15, lastMin: null }, ot: null };

test('lectura mezclada: con rayos cerca es tormenta aunque el radar la vea débil', () => {
  const ctx = { ...base, rayos: { n: 12, windowMin: 15, lastMin: 2 } };
  const m = mixWord('lluvia débil a moderada', 28, ctx);
  assert.equal(m.word, 'Tormenta · lluvia débil a moderada');
  assert.ok(m.notes.some((n) => n.includes('12 rayos')));
  assert.ok(m.notes.some((n) => n.includes('ve débil')));
  // Sin rayos ni tope: queda la palabra del radar.
  assert.equal(mixWord('lluvia débil a moderada', 28, base).word, 'lluvia débil a moderada');
  assert.equal(mixWord('lluvia débil a moderada', 28, null).word, 'lluvia débil a moderada');
});

test('lectura mezclada: tope que sobresale la hace tormenta fuerte; «tormenta» no se repite', () => {
  const ctx = { ...base, rayos: { n: 300, windowMin: 15, lastMin: 0 }, ot: { btK: 197.8, anvilK: 206.6, flashes: 300, km: 4, uv: null } };
  assert.equal(stormClass(ctx), 'fuerte');
  assert.equal(mixWord('lluvia intensa, tormenta', 50, ctx).word, 'Tormenta fuerte · lluvia intensa');
  // Sin radar: lo grande es la tormenta.
  const h = satHeadline(ctx)!;
  assert.equal(h.value, 'Tormenta fuerte');
  assert.match(h.word, /300 rayos/);
  // Sin tormenta: el tope de la nube.
  assert.equal(satHeadline(base)!.value, '-40 °C');
});

test('ruido: eco quieto o sin nube y sin rayos; con rayos nunca', () => {
  assert.ok(noiseReasons({ ...base, tC: 25 }, false));
  assert.ok(noiseReasons({ ...base, tC: null }, true));
  assert.equal(noiseReasons({ ...base, tC: -50 }, true), null);
  assert.equal(noiseReasons({ ...base, tC: -10 }, false), null);
  assert.equal(noiseReasons({ ...base, tC: 25, rayos: { n: 3, windowMin: 15, lastMin: 2 } }, true), null);
});
