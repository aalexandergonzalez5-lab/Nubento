import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SAT_GRID, satCode, type GridSpec } from '../../shared/satelite.ts';
import { findColdUV, findOvershootingTops, otHeightKm } from '../../shared/topes.ts';
import { countNear, SatTops } from '../providers/goes/topes.ts';
import { SatStorms } from '../providers/goes/tormentas.ts';

// Grilla chica: 2° × 2° alrededor de (-63, -33), celdas de 0,025°.
const G0: GridSpec = { w: -64, s: -34, e: -62, n: -32, step: 0.025, W: 80, H: 80 };

/** Yunque de `anvil` K en un círculo de 40 km, con burbujas frías de 2×2 celdas. */
function scene(anvil: number, bubbles: [number, number, number][], G: GridSpec = G0): Uint8Array {
  const cell = (lon: number, lat: number) => Math.floor((G.n - lat) / G.step) * G.W + Math.floor((lon - G.w) / G.step);
  const ir = new Uint8Array(G.W * G.H).fill(satCode(290));
  for (let j = 0; j < G.H; j++)
    for (let i = 0; i < G.W; i++) {
      const lon = G.w + (i + 0.5) * G.step, lat = G.n - (j + 0.5) * G.step;
      if (Math.hypot((lon + 63) * 111.32 * 0.84, (lat + 33) * 111.32) < 40) ir[j * G.W + i] = satCode(anvil);
    }
  for (const [lon, lat, k] of bubbles)
    for (const [dx, dy] of [[0, 0], [G.step, 0], [0, G.step], [G.step, G.step]]) ir[cell(lon + dx, lat - dy)] = satCode(k);
  return ir;
}

test('topes que sobresalen (Bedka 2010): burbuja ≥ 6,5 K más fría que el yunque y bajo la tropopausa', () => {
  const ir = scene(212, [[-63, -33, 200]]);
  const tops = findOvershootingTops(ir, G0, () => 206);
  assert.equal(tops.length, 1);
  assert.ok(Math.abs(tops[0].lon + 63) < 0.05 && Math.abs(tops[0].lat + 33) < 0.05);
  assert.ok(Math.abs(tops[0].anvilK - 212) < 1);
  // 12 K más frío que el yunque: ~1,3–1,7 km arriba (7–9 K por km).
  const [a, b] = otHeightKm(tops[0]);
  assert.ok(a > 1.2 && b < 1.8, `${a}–${b}`);
  // Más cálida que la tropopausa del modelo: no atraviesa nada.
  assert.equal(findOvershootingTops(ir, G0, () => 195).length, 0);
  // Sin modelo no se detecta.
  assert.equal(findOvershootingTops(ir, G0, () => NaN).length, 0);
});

test('topes que sobresalen: poca diferencia con el yunque, yunque cálido o tope > 215 K no cuentan', () => {
  // Solo 4 K más frío que el yunque.
  assert.equal(findOvershootingTops(scene(208, [[-63, -33, 204]]), G0, () => 230).length, 0);
  // Yunque de 235 K (más de 225 K): no hay yunque que valga.
  assert.equal(findOvershootingTops(scene(235, [[-63, -33, 212]]), G0, () => 230).length, 0);
  // 218 K: más de 215 K.
  assert.equal(findOvershootingTops(scene(230, [[-63, -33, 218]]), G0, () => 230).length, 0);
});

test('topes que sobresalen: dos burbujas a menos de 15 km cuentan como una (la más fría); a 25 km, dos', () => {
  const near = findOvershootingTops(scene(212, [[-63, -33, 200], [-63, -33.09, 203]]), G0, () => 210);
  assert.equal(near.length, 1);
  assert.ok(near[0].btK < 201);
  const far = findOvershootingTops(scene(212, [[-63.15, -33, 200], [-62.85, -33, 203]]), G0, () => 210);
  assert.equal(far.length, 2);
});

test('topes por satélite: rayos a menos de 10 km de cada tope; sin rayos de esa hora, null', () => {
  const ir = scene(212, [[-63, -33, 200]], SAT_GRID);
  const t0 = Date.UTC(2026, 11, 18, 2, 10);
  const sat = { irFrame: () => ({ time: t0, ir }), newest: () => '20263520210' };
  const n = 9, z = new Float32Array(n);
  const gfs = { run: 'r', valid: 'v', west: -64, north: -32, step: 1, ni: 3, nj: 3, h0: z, hm20: z, ground: z, surfw: z, areape: z, areane: z, tlow: z, ttrop: new Float32Array(n).fill(206), u250: new Float32Array(n).fill(NaN), v250: new Float32Array(n).fill(NaN) };
  const scan = t0 + 7.5 * 60_000;
  const flashes = [
    { lon: -63.02, lat: -33.02, t: scan, energyFj: 1 },
    { lon: -63.05, lat: -33.03, t: scan - 60_000, energyFj: 1 },
    { lon: -63.5, lat: -33, t: scan, energyFj: 1 },
  ];
  let have = true;
  const glm = { flashesBetween: () => (have ? flashes : null) };
  const s = new SatTops(sat, () => gfs, glm);
  const r = s.get();
  assert.equal(r.tops.length, 1);
  assert.equal(r.tops[0].flashes, 2);
  have = false;
  assert.equal(s.get().tops[0].flashes, null);
  assert.equal(new SatTops(sat, () => null, glm).get().reason, 'falta la tropopausa del modelo (GFS)');
  assert.equal(countNear(flashes, -63, -33, 10), 2);
});

/** Yunque con tope frío en (-63, -33) y una zona cálida de 3×3 celdas a `km` hacia el este. */
function uvScene(anvil: number, warm: number, km: number): Uint8Array {
  const ir = scene(anvil, [[-63, -33, 198]]);
  const lon = -63 + km / (111.32 * Math.cos((33 * Math.PI) / 180));
  const ci = Math.floor((lon - G0.w) / G0.step), cj = Math.floor((G0.n + 33) / G0.step);
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) ir[(cj + dj) * G0.W + ci + di] = satCode(warm);
  return ir;
}

test('U/V fría (Bedka 2010 / EUMETSAT): zona ≥ 10 K más cálida que el tope, ≤ 225 K, viento abajo y a ≤ 35 km', () => {
  const top = { lon: -63, lat: -33, btK: 198 };
  const east = { u: 30, v: 0 };
  // Zona de 214 K a 20 km al este con viento hacia el este: sí.
  const uv = findColdUV(top, uvScene(206, 214, 20), G0, east);
  assert.ok(uv, 'tenía que encontrarla');
  assert.ok(Math.abs(uv.km - 20) < 3 && uv.diffK >= 15, JSON.stringify(uv));
  // Viento hacia el oeste: la zona queda viento arriba, no cuenta.
  assert.equal(findColdUV(top, uvScene(206, 214, 20), G0, { u: -30, v: 0 }), null);
  // Viento hacia el norte: 90° de diferencia (más de 45°), no cuenta.
  assert.equal(findColdUV(top, uvScene(206, 214, 20), G0, { u: 0, v: 30 }), null);
  // Solo 6 K más cálida que el tope (yunque más frío todavía alrededor): no alcanza los 10 K.
  assert.equal(findColdUV(top, uvScene(196, 204, 20), G0, east), null);
  // Zona de 230 K: más de 225 K (no es yunque).
  assert.equal(findColdUV(top, uvScene(206, 230, 20), G0, east), null);
  // A 45 km: más lejos que 35 km.
  assert.equal(findColdUV(top, uvScene(206, 214, 45), G0, east), null);
  // Sin viento del modelo no se busca.
  assert.equal(findColdUV(top, uvScene(206, 214, 20), G0, null), null);
});

test('U/V fría: una zona cálida en el borde del yunque no cuenta', () => {
  // Yunque de 40 km de radio: a 36 km del centro la zona tiene cielo despejado al lado.
  const top = { lon: -63, lat: -33, btK: 198 };
  const ir = uvScene(206, 214, 34);
  assert.equal(findColdUV(top, ir, G0, { u: 30, v: 0 }), null);
});

test('tormentas: mirar una imagen vieja no deja sin tormentas a la más nueva', (t) => {
  const t0 = Date.parse('2026-12-22T17:00:00Z');
  const ir = scene(206, [[-63, -33, 198]], SAT_GRID);
  const rayos = Array.from({ length: 40 }, (_, i) => ({ lon: -63, lat: -33, t: t0 + i * 60_000, energyFj: 1 }));
  const fr = ['1', '2', '3', '4'].map((id, i) => ({ id, time: new Date(t0 + i * 600_000).toISOString(), vis: false, wv: false }));
  const sat = { frames: () => ({ generatedAt: '', frames: fr }), irFrame: (id: string) => ({ time: t0 + (Number(id) - 1) * 600_000, ir }) } as never;
  const s = new SatStorms(sat, { tops: () => ({ tops: [] }), flashesBetween: (a: number, b: number) => rayos.filter((r) => r.t >= a && r.t <= b), longFlashes: () => null, dsi: () => null } as never);
  t.mock.timers.enable({ apis: ['Date'], now: t0 + 40 * 60_000 });
  const n = s.get(null).storms.length;
  assert.ok(n > 0);
  s.get('1');
  t.mock.timers.tick(61_000); // la respuesta guardada dura 1 minuto
  const r = s.get(null);
  assert.equal(r.reason, null);
  assert.equal(r.storms.length, n);
});
