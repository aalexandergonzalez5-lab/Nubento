import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convexHull, groupAt, groupCores, coresForFrames, stormMotion, type Core } from './nucleos.ts';

const sq = (lon: number, lat: number, d: number): [number, number][] => [
  [lon - d, lat - d],
  [lon + d, lat - d],
  [lon + d, lat + d],
  [lon - d, lat + d],
];
const core = (lon: number, lat: number, d: number, poh: number, radar = 'RMA1', top = 10000): Core => ({
  lon,
  lat,
  dbz: 50,
  maxDbz: 50 + poh * 10,
  topM: top - 500,
  topDbz: 30,
  ring: sq(lon, lat, d),
  hail: { poh, mesh: poh * 20, vild: 2, h45: 7000, h0: 4500, hm20: 7600, top },
  radar,
  time: '2026-12-17T21:00:00Z',
});

test('núcleos que se superponen son una sola tormenta, con lo peor de ellos', () => {
  const g = groupCores([core(-64, -32, 0.05, 0.9), core(-63.95, -32, 0.05, 0.9), core(-63.9, -32, 0.03, 0.3), core(-62, -33, 0.05, 0.5)]);
  assert.equal(g.length, 2);
  const big = g.find((x) => x.cores.length === 3)!;
  assert.equal(big.poh, 0.9);
  assert.equal(big.topM, 10000);
  assert.ok(big.topAsl);
  // El contorno abarca a los tres.
  assert.ok(big.hull.some(([x]) => x < -64.04) && big.hull.some(([x]) => x > -63.88));
});

test('el mismo núcleo visto por dos radares no se dibuja dos veces', () => {
  const g = groupCores([core(-64, -32, 0.02, 0.7, 'RMA1'), core(-64.01, -32.005, 0.02, 0.9, 'RMA2')]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].radars.sort(), ['RMA1', 'RMA2']);
  assert.equal(g[0].poh, 0.9);
});

test('núcleos separados quedan separados', () => {
  assert.equal(groupCores([core(-64, -32, 0.02, 0.5), core(-63.8, -32, 0.02, 0.5)]).length, 2);
});

test('envolvente convexa de un cuadrado con un punto adentro', () => {
  const h = convexHull([...sq(0, 0, 1), [0, 0]]);
  assert.equal(h.length, 4);
});

test('tocar adentro o cerca encuentra la tormenta', () => {
  const g = groupCores([core(-64, -32, 0.05, 0.9)]);
  assert.ok(groupAt(g, -64.01, -32.01, 3));
  assert.equal(groupAt(g, -63, -32, 3), null);
});

test('núcleos del cuadro: misma hora ±90 s o, en el último, el más reciente', () => {
  const recs = [
    { radar: 'RMA1', time: '2026-12-17T21:00:00Z', cores: [core(-64, -32, 0.02, 0.5)] },
    { radar: 'RMA1', time: '2026-12-17T20:50:00Z', cores: [core(-64, -32, 0.02, 0.3), core(-63, -32, 0.02, 0.3)] },
  ];
  assert.equal(coresForFrames(recs, [{ radar: 'RMA1', time: '2026-12-17T21:01:00Z' }]).length, 1);
  assert.equal(coresForFrames(recs, [{ radar: 'RMA1', time: '2026-12-17T21:05:00Z' }]).length, 0);
  assert.equal(coresForFrames(recs, [{ radar: 'RMA1', time: '2026-12-17T21:05:00Z' }], true).length, 1);
});

test('movimiento de las tormentas: la mediana de los desplazamientos de núcleos entre volúmenes', () => {
  // Tres tormentas que van al este a ~40 km/h (≈ 6 km en 9 min), y una que aparece sola (no cuenta).
  const at = (min: number) => new Date(Date.UTC(2026, 11, 17, 21, min)).toISOString();
  const kx = 111.32 * Math.cos((32 * Math.PI) / 180);
  const recs = [0, 9, 18].map((m) => ({
    radar: 'RMA1',
    time: at(m),
    cores: [
      [-64, -32],
      [-63.5, -32.4],
      [-63, -32.8],
    ]
      .map(([lon, lat]) => core(lon + ((40 * m) / 60) / kx, lat, 0.02, 0.3))
      .concat(m === 18 ? [core(-62, -31, 0.02, 0.3)] : []),
  }));
  const mo = stormMotion(recs)!;
  assert.ok(mo, 'hay movimiento');
  assert.ok(Math.abs(mo.kmh - 40) < 3, `~40 km/h, dio ${mo.kmh}`);
  assert.ok(Math.abs(mo.heading - 90) < 5, `hacia el este, dio ${mo.heading}`);
  assert.equal(mo.n, 6);
  assert.equal(stormMotion(recs.slice(0, 1)), null);
});
