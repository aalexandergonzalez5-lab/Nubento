import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CeldaRayos } from '../celdas-rayos.ts';
import { Celdas, rumboEn, type VientoEn, juntar } from '../rumbo.ts';

const viento: VientoEn = () => [[5, 0], [10, 0], [15, 0], [30, 0]];
const c = (lon: number, lat: number, m: [number, number] | null): CeldaRayos => ({ lon, lat, r: 10, perMin: 5, motion: null, medido: m && { kmh: m[0], heading: m[1] } });
const dif = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

test('rumbo: sin medición va con el viento, apenas a la izquierda; sin nada no se inventa', () => {
  const r = rumboEn({ lon: -60, lat: -32 }, [], viento)!;
  assert.ok(r.heading < 90 && r.heading > 65, `al este, un poco al norte: ${r.heading}`);
  assert.ok(r.kmh > 45 && r.kmh < 60, String(r.kmh));
  assert.equal(rumboEn({ lon: -60, lat: -32 }, [], () => null), null);
  // En la cordillera no hay 850 ni 700 hPa.
  assert.ok(rumboEn({ lon: -69, lat: -32 }, [], () => [[NaN, NaN], [NaN, NaN], [15, 0], [30, 0]]));
});

test('rumbo: una medición disparatada no manda si las vecinas dicen otra cosa', () => {
  const loca = c(-60, -32, [100, 270]), vs = [loca, c(-60.3, -32, [50, 95]), c(-59.7, -32.1, [55, 85]), c(-60, -31.7, [50, 90])];
  const r = rumboEn(loca, vs.map((x) => ({ c: x, min: 0 })), viento, loca)!;
  assert.ok(dif(r.heading, 90) < 30, JSON.stringify(r));
});

test('rumbo: si todas miden lo mismo contra el viento, gana lo medido', () => {
  const vs = [c(-60, -32, [40, 180]), c(-60.3, -32, [40, 180]), c(-59.7, -32.1, [40, 180]), c(-60, -31.7, [40, 180])];
  const r = rumboEn(vs[0], vs.map((x) => ({ c: x, min: 0 })), viento, vs[0])!;
  assert.ok(dif(r.heading, 180) < 25, JSON.stringify(r));
});

test('celdas: dos tormentas a 32 km son dos, y ninguna de las muchas que hay queda afuera', () => {
  const t = Date.UTC(2026, 11, 22, 20), fl: { lon: number; lat: number; t: number }[] = [];
  const pone = (lon: number, lat: number) => {
    for (let i = 0; i < 40; i++) fl.push({ lon: lon + Math.sin(i * 7) * 0.05, lat: lat + Math.cos(i * 5) * 0.05, t: t - i * 14_000 });
  };
  pone(-60, -32);
  pone(-59.66, -32);
  for (let i = 0; i < 60; i++) pone(-70 + (i % 10) * 1.5, -40 - Math.floor(i / 10));
  const cs = new Celdas((a, b) => fl.filter((x) => x.t >= a && x.t <= b)).en(t)!;
  assert.equal(cs.filter((x) => x.lat > -33).length, 2);
  assert.equal(cs.length, 62);
  assert.equal(new Celdas(() => null).en(t), null);
});

test('celdas: las zonas de rayos de una misma tormenta se juntan, y cada rayo cuenta una sola vez', () => {
  const t = Date.UTC(2026, 11, 23, 21), z = (lon: number, lat: number, perMin: number) => ({ lon, lat, r: 12, perMin, motion: null });
  // Las de la supercelda de La Rioja del 23/12/2026, y otra tormenta a 100 km.
  const cs = [z(-66.304, -30.635, 40.7), z(-66.133, -30.593, 7.6), z(-66.495, -30.59, 14.4), z(-66.207, -30.78, 5.8), z(-65.2, -30.6, 9)];
  const fl = Array.from({ length: 500 }, (_, i) => ({ lon: -66.3 + Math.sin(i) * 0.1, lat: -30.63, t: t - i * 1000 }));
  const js = juntar(cs, fl, t);
  assert.deepEqual(js.map((c) => c.perMin), [50, 9]);
  assert.ok(Math.abs(js[0].lon + 66.3) < 0.1 && js[0].r <= 35);
});
