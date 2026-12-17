import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LightningStore, windowToAsk } from './rayos-store.ts';
import type { LightningResponse } from '../../shared/rayos.ts';

const T = Date.parse('2026-12-17T20:10:30Z');
const resp = (latest: number, windowMin: number, flashes: [number, number, number, number][], coveredFrom?: number): LightningResponse => ({
  generatedAt: new Date(latest).toISOString(),
  latest: new Date(latest).toISOString(),
  windowMin,
  coveredFrom: new Date(coveredFrom ?? latest - windowMin * 60_000).toISOString(),
  source: { id: 'goes-glm', label: '', url: '', ok: true, lastSuccess: null, lastAttempt: null, error: null, items: 0, note: null },
  flashes,
});

test('los rayos se guardan por minuto y el último minuto se reemplaza en el próximo pedido', () => {
  const s = new LightningStore();
  const changed = s.ingest(resp(T, 5, [[-64, -31, 10, 1], [-64.5, -31.2, 100, 1], [-60, -30, 250, 1]]));
  // 20:05:30 → 20:10:30: minutos completos 20:06…20:09 (20:05 empieza antes de lo cubierto, 20:10 está a medias).
  assert.equal(changed.length, 4);
  assert.equal(s.partial, Math.floor(T / 60_000));
  const got: number[] = [];
  s.each(T - 5 * 60_000, T, (_lon, _lat, t) => got.push((T - t) / 1000));
  assert.deepEqual(got.sort((a, b) => a - b), [10, 100, 250]);
  // Llega otro pedido 30 s después: el minuto 20:10 queda con el rayo nuevo y el de antes (el servidor manda los dos).
  s.ingest(resp(T + 30_000, 5, [[-63, -32, 5, 1], [-64, -31, 40, 1]]));
  let n = 0;
  s.each(T - 60_000, T + 30_000, () => n++);
  assert.equal(n, 2);
});

test('lo que el servidor todavía no bajó no se toma como minutos sin rayos', () => {
  const s = new LightningStore();
  s.ingest(resp(T, 30, [], T - 3 * 60_000));
  assert.equal(s.firstGap(T - 30 * 60_000, T), Math.ceil((T - 30 * 60_000) / 60_000) * 60_000);
  assert.equal(windowToAsk(T, s.firstGap(T - 30 * 60_000, T)), 60);
  assert.equal(windowToAsk(T, s.firstGap(T - 2 * 60_000, T)), 5);
});

test('histograma por tramos y borrado de lo viejo', () => {
  const s = new LightningStore();
  s.ingest(resp(T, 15, [[-64, -31, 10, 1], [-64, -31, 20, 1], [-70, -40, 400, 1]]));
  const h = s.histogram(T - 10 * 60_000, T, 5, (lon) => lon > -65);
  assert.equal(h.length, 2);
  assert.equal(h[1], 2);
  assert.equal(h[0], 0);
  s.prune(T - 60_000);
  assert.ok((s.oldest() ?? 0) >= T - 120_000);
});
