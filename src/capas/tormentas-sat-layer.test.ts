import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { nucleoEn } from './tormentas-sat-layer.ts';

test('tocar cualquier parte de un núcleo lo elige; lejos de todos, ninguno', () => {
  const caja = (x: number, y: number, d: number) => [[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d]] as [number, number][];
  const xs = [{ id: 1, lon: -60, lat: -31, r: 10, zonas: [caja(-60, -31, 0.3)] }, { id: 2, lon: -59.6, lat: -31, r: 10, zonas: [caja(-59.7, -31, 0.3)] }, { id: 3, lon: -62, lat: -31, r: 12 }] as unknown as SatStorm[];
  const en = (x: number, y: number) => nucleoEn(xs, x, y)?.id ?? null;
  assert.deepEqual([en(-60.2, -31.2), en(-59.8, -31), en(-59.5, -31.25), en(-62.1, -31), en(-62.3, -31), en(-61, -31)], [1, 2, 2, 3, null, null]);
});
