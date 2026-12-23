import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acumHeadline, lluviaHeadline, satHeadline, stormClass, type PointCtx } from './mezcla.ts';

const base: PointCtx = { frame: 'x', tC: -40, rr: 3, tipo: 'lluvia', rayos: { n: 0, windowMin: 15, lastMin: null }, ot: null, acum: { '1': 4, '3': 0.2, '24': null } };

test('lluvia: con rayos cerca es tormenta aunque la lluvia sea débil', () => {
  const m = lluviaHeadline({ ...base, rr: 1, rayos: { n: 12, windowMin: 15, lastMin: 2 } })!;
  assert.equal(m.value, 'Lluvia débil');
  assert.equal(m.word, 'Tormenta · estimada por satélite');
  assert.ok(m.notes.some((n) => n.includes('12 rayos')));
  assert.equal(lluviaHeadline(base)!.value, 'Lluvia moderada');
  assert.ok(lluviaHeadline({ ...base, rrF: 0.1 })!.notes.some((n) => n.includes('~10 veces')), 'si exagera, lo dice');
  assert.equal(lluviaHeadline({ ...base, rrF: 0.9 })!.notes.length, 0);
});

test('lluvia: sin lluvia, con tormenta cerca, nieve y sin estimación', () => {
  assert.equal(lluviaHeadline({ ...base, rr: 0 })!.value, 'Sin lluvia');
  assert.equal(lluviaHeadline({ ...base, rr: 0, rayos: { n: 3, windowMin: 15, lastMin: 1 } })!.word, 'Tormenta cerca');
  assert.match(lluviaHeadline({ ...base, tipo: 'nieve' })!.value, /nieve/i);
  assert.equal(lluviaHeadline({ ...base, rr: null }), null);
  assert.equal(lluviaHeadline(null), null);
});

test('con un tope que sobresale y muchos rayos es muy fuerte; con la lluvia apagada, lo grande es la tormenta o la nube', () => {
  const ctx = { ...base, rayos: { n: 300, windowMin: 15, lastMin: 0 }, ot: { btK: 197.8, anvilK: 206.6, flashes: 300, km: 4, uv: null } };
  assert.equal(stormClass(ctx), 2);
  assert.equal(stormClass({ ...ctx, rayos: { n: 30, windowMin: 15, lastMin: 0 } }), 1);
  assert.equal(stormClass({ ...ctx, rayos: { n: 900, windowMin: 15, lastMin: 0 }, ot: { ...ctx.ot, uv: { diffK: 6, km: 30 } } }), 3);
  assert.equal(satHeadline(ctx)!.value, 'Tormenta muy fuerte');
  assert.match(satHeadline(ctx)!.word, /300 rayos/);
  assert.equal(satHeadline(base)!.value, '-40 °C');
});

test('acumulado: valor, menos de medio milímetro y ventana sin datos', () => {
  assert.equal(acumHeadline(base, 1)!.value, '~4');
  assert.equal(acumHeadline(base, 3)!.value, '< 0,5');
  assert.equal(acumHeadline(base, 24), null);
});
