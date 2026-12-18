import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelStore } from '../providers/modelos/index.ts';
import { cellOf, N } from '../providers/modelos/region.ts';
import { ship } from '../providers/modelos/calc.ts';
import type { ModelSource, StepFields } from '../providers/modelos/fuentes.ts';

test('SHIP: fórmula y ajustes del SPC', () => {
  // 3000 J/kg, 13 g/kg, 7 °C/km, −12 °C, 25 m/s → 3000·13·7·12·25/42e6 = 1,95
  assert.ok(Math.abs(ship(3000, 13, 7, -12, 25, 3500)! - 1.95) < 0.01);
  // Topes: cortante 40 → 27, razón de mezcla 15 → 13,6, T500 −3 → −5,5.
  assert.ok(Math.abs(ship(3000, 15, 7, -3, 40, 3500)! - (3000 * 13.6 * 7 * 5.5 * 27) / 42e6) < 1e-9);
  // Ajustes por MUCAPE < 1300, gradiente < 5,8 y 0 °C < 2400 m.
  const base = (1000 * 12 * 5 * 10 * 20) / 42e6;
  assert.ok(Math.abs(ship(1000, 12, 5, -10, 20, 1200)! - base * (1000 / 1300) * (5 / 5.8) * 0.5) < 1e-9);
  assert.equal(ship(0, 12, 7, -10, 20, 3000), 0);
});

test('resumen por día en hora argentina, lluvia del día y máximos de la zona', async () => {
  const c = cellOf(-60.6, -32.9);
  const fill = (v: number) => new Float32Array(N).fill(v);
  // Corrida 18/12 12 UTC (09 h en Argentina); pasos cada 6 h hasta 48 h.
  const src: ModelSource = {
    id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [0, 6, 12, 18, 24, 30, 36, 42, 48], everyH: 6,
    latestRun: async () => new Date('2026-12-18T12:00:00Z'),
    step: async (_run, h): Promise<StepFields> => {
      const cape = fill(100 * h);
      cape[c + 1] = 5000; // un vecino con mucho CAPE: NO cuenta (se usa el valor del punto)
      cape[c] = h === 6 ? 900 : cape[c];
      return { cape, ship: fill(h / 10), shear: fill(10), gust: fill(h), precip: fill(h), fzl: fill(4000 - h), lr75: fill(7), shear01: fill(h / 4), pwat: fill(30) };
    },
  };
  const store = new ModelStore([src]);
  await store.refresh(src, Date.parse('2026-12-18T13:00:00Z'));
  const r = store.point(-60.6, -32.9, Date.parse('2026-12-18T13:00:00Z'));
  const days = r.models[0].days;
  assert.deepEqual(days.map((d) => d.date), ['2026-12-18', '2026-12-19', '2026-12-20']);
  // 18/12: pasos de 12, 18 y 00 UTC (09, 15 y 21 h); el de 06 UTC ya es 03 h del 19.
  assert.equal(days[0].steps, 3);
  assert.equal(days[0].cape, 1200);
  assert.equal(days[0].peakHour, 21);
  assert.equal(days[1].shear01, 9);
  assert.equal(days[0].precip, 12);
  assert.equal(days[0].fzl, 3990);
  // 19/12: pasos de 18 a 36 h → lluvia 36 − 12 = 24 mm.
  assert.equal(days[1].precip, 24);
  assert.equal(days[1].ship, 3.6);
});
