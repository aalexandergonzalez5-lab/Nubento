import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtRate, hailWord, hdr, logPos, rainRate, rateWord, RR_MIN, HAIL_CAP_DBZ } from './derivados.ts';

test('rainRate: Z-R convectiva y Marshall-Palmer', () => {
  // 53 dBZ con Z = 300·R^1.4 ≈ 104 mm/h (el tope clásico del WSR-88D).
  assert.ok(Math.abs(rainRate(53, 'conv', true) - 104) < 2);
  // 30 dBZ: MP da ~2,7 mm/h, convectiva ~2,8.
  assert.ok(Math.abs(rainRate(30, 'mp', true) - 2.73) < 0.1);
  assert.ok(rainRate(40, 'conv', true) > rainRate(30, 'conv', true));
});

test('rainRate: el tope de granizo frena por encima de 53 dBZ', () => {
  assert.equal(rainRate(65, 'conv', true), rainRate(HAIL_CAP_DBZ, 'conv', true));
  assert.ok(rainRate(65, 'conv', false) > rainRate(65, 'conv', true));
});

test('escala logarítmica y textos', () => {
  assert.equal(logPos(RR_MIN, RR_MIN, 150), 0);
  assert.equal(logPos(150, RR_MIN, 150), 1);
  assert.ok(logPos(1, RR_MIN, 150) > 0.3);
  assert.equal(typeof fmtRate(12.34), 'string');
  assert.notEqual(rateWord(1), rateWord(60));
});

test('HDR: lluvia fuerte sin señal, granizo con señal', () => {
  // Lluvia de 50 dBZ con gotas grandes (ZDR 3 dB): f = 60 → HDR −10, sin señal.
  assert.ok(hdr(50, 3) < 0);
  // 60 dBZ con ZDR 0 (granizo que rueda): HDR +33.
  assert.equal(hdr(60, 0), 33);
  // Tramo intermedio: ZDR 1 → f = 46.
  assert.equal(hdr(50, 1), 4);
  assert.notEqual(hailWord(5), hailWord(25));
});
