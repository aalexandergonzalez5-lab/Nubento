import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeText, BINS, cellAt, cellRates, cellRefOf, lightningJump, stormFromCores } from './celdas.ts';
import type { RadarTopsResponse } from '../../shared/radar.ts';

const MIN = 60_000;
const end = Date.UTC(2026, 11, 17, 18, 0);

test('celdas: la tormenta se mueve con su velocidad (60 km/h al este = 1 km por minuto)', () => {
  const c = { lon: -60, lat: -34, kmh: 60, heading: 90, rKm: 10, t: end };
  const [lon, lat] = cellAt(c, end - 10 * MIN);
  assert.ok(Math.abs((lon - -60) * 111.32 * Math.cos((34 * Math.PI) / 180) + 10) < 0.05, '10 min antes estaba 10 km al oeste');
  assert.ok(Math.abs(lat - -34) < 1e-9);
});

test('celdas: cada rayo cuenta para la tormenta donde estaba a esa hora, y para una sola', () => {
  const a = { lon: -60, lat: -34, kmh: 60, heading: 90, rKm: 8, t: end };
  const b = { lon: -59.7, lat: -34, kmh: 0, heading: 0, rKm: 8, t: end };
  const kmLon = 111.32 * Math.cos((34 * Math.PI) / 180);
  // 15 min antes A estaba 15 km al oeste: un rayo ahí es de A; uno en la posición actual de A hace 15 min, de nadie.
  const fl: [number, number, number][] = [
    [-60 - 15 / kmLon, -34, end - 15 * MIN + 1000],
    [-60, -34, end - 15 * MIN + 1000],
    [-59.7, -34, end - 1000],
    [-59.7, -34, end - 1000],
  ];
  const [ra, rb] = cellRates(fl, [a, b], end);
  assert.equal(ra.length, BINS);
  assert.equal(ra.reduce((x, y) => x + y, 0) * 2, 1);
  assert.equal(rb.at(-1), 1, '2 rayos en 2 min = 1/min');
});

test('salto de rayos (2σ): ritmo parejo y después un aumento brusco', () => {
  const steady = [4, 5, 4, 5, 4, 5, 4, 5, 4, 5];
  assert.equal(lightningJump(steady, end), null);
  const jump = [4, 5, 4, 5, 4, 5, 4, 5, 4, 16];
  const j = lightningJump(jump, end)!;
  assert.ok(j && j.at === end && j.rate === 16 && j.dfrdt > 2 * j.sigma);
  // Aumento brusco pero con muy pocos rayos: no cuenta.
  assert.equal(lightningJump([0, 0, 0, 0, 0, 0, 0, 0, 0, 3], end), null);
  // Salto hace 4 min: se lo recuerda con su hora.
  const old = lightningJump([4, 5, 4, 5, 4, 5, 4, 16, 15, 15], end)!;
  assert.equal(old.at, end - 4 * MIN);
  assert.match(badgeText({ rates: [4, 5, 4, 5, 4, 5, 4, 16, 15, 15], end, jump: old, complete: true }), /SALTO DE RAYOS/);
  assert.equal(badgeText({ rates: [0, 0, 0, 0, 0, 0, 0, 0, 1, 6], end, jump: null, complete: true }), '6 rayos/min, sube');
});

test('celdas: tope y granizo del núcleo del OHMC más nuevo dentro de la tormenta', () => {
  const box: [number, number, number, number] = [-60.1, -34.1, -59.9, -33.9];
  const ref = cellRefOf({ lon: -60, lat: -34, kmh: 0, heading: 0, box }, end);
  assert.ok(ref.rKm > 15 && ref.rKm < 20);
  const core = (lon: number, topM: number, poh: number) => ({ lon, lat: -34, dbz: 50, maxDbz: 60, topM, hail: { poh, mesh: 20, vild: 3, h45: 8000, h0: 4000, hm20: 7000, top: topM + 50 } });
  const tops = {
    generatedAt: '',
    records: [
      { radar: 'RMA1', time: new Date(end - 30 * MIN).toISOString(), strategy: null, vol: null, cores: [core(-60, 15000, 1)] },
      { radar: 'RMA1', time: new Date(end - 2 * MIN).toISOString(), strategy: null, vol: null, cores: [core(-60.01, 11000, 0.7), core(-58, 16000, 1)] },
    ],
  } as unknown as RadarTopsResponse;
  const s = stormFromCores(tops, ref)!;
  assert.equal(s.topM, 11050);
  assert.equal(s.poh, 0.7);
  assert.equal(s.meshMm, 20);
});
