import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addHail, beamHeight, estimateHail } from '../estimar-granizo.ts';
import { decodeGrib2 } from '../providers/gfs/grib2.ts';
import { candidates, crossing, isoAt, parseIdx, type IsoGrid } from '../providers/gfs/index.ts';
import { parseTopsFeatures } from '../providers/webmet/parse.ts';

const fx = (p: string) => new URL(`./fixtures/${p}`, import.meta.url);

test('GRIB2 del GFS (empaquetado complejo con diferencias espaciales): isoterma de 0 °C real', () => {
  const f = decodeGrib2(new Uint8Array(readFileSync(fx('gfs/hgt-0c-1p00.grb2'))));
  assert.equal(f.ni, 360);
  assert.equal(f.nj, 181);
  assert.equal(f.la1, 90);
  assert.equal(f.northToSouth, true);
  const at = (lon: number, lat: number) => f.values[Math.round(90 - lat) * f.ni + Math.round((lon + 360) % 360)];
  // Diciembre: ~4,5 km en Córdoba, ~5,5 km en el ecuador, cerca del suelo en Tierra del Fuego.
  assert.ok(Math.abs(at(-64, -31) - 4500) < 400, String(at(-64, -31)));
  assert.ok(at(-60, 0) > 4800 && at(-60, 0) < 6000);
  assert.ok(at(-68, -54) < 1500);
  for (const v of f.values) assert.ok(Number.isFinite(v) && v > -1000 && v < 7000);
});

test('índice del GFS, corridas candidatas e isoterma en una columna', () => {
  const idx = parseIdx('1:0:d=2026121712:PRMSL:mean sea level:anl:\n2:1000:d=2026121712:HGT:0C isotherm:anl:\n3:2500:d=2026121712:TMP:500 mb:anl:\n');
  assert.deepEqual(idx[1], { start: 1000, end: 2499, name: 'HGT:0C isotherm' });
  assert.equal(idx[2].end, -1);
  const c = candidates(Date.parse('2026-12-17T16:40:00Z'));
  assert.match(c[0].url, /gfs\.20261217\/12\/atmos\/gfs\.t12z\.pgrb2\.1p00\.f006$/);
  assert.match(c[1].url, /gfs\.20261217\/06\/atmos\/gfs\.t06z\.pgrb2\.1p00\.f012$/);
  assert.equal(crossing([1000, 3000, 5000, 7000], [20, 8, -6, -22], -20), 5000 + (14 / 16) * 2000);
  assert.equal(crossing([1000, 3000], [-25, -30], -20), 1000);
  assert.ok(Number.isNaN(crossing([1000, 3000], [5, 0], -20)));
});

test('POH y MESH: más alto el eco fuerte sobre la isoterma de 0 °C, más probabilidad y más tamaño', () => {
  const base = { h0: 4300, hm20: 7300, ground: 0 };
  const debil = estimateHail({ ...base, zLow: 48, hLow: 1000, zTop: 30, hTop: 5000 });
  assert.equal(debil.poh, 0); // 45 dBZ por debajo de los 0 °C
  assert.equal(debil.mesh, 0);
  const media = estimateHail({ ...base, zLow: 55, hLow: 3900, zTop: 41, hTop: 8793 });
  assert.ok(media.poh > 0.6 && media.poh < 0.85, String(media.poh));
  assert.ok(media.mesh > 3 && media.mesh < 15, String(media.mesh));
  const fuerte = estimateHail({ ...base, zLow: 65, hLow: 1500, zTop: 55, hTop: 12000 });
  assert.equal(fuerte.poh, 1);
  assert.ok(fuerte.mesh > 30 && fuerte.mesh < 60, String(fuerte.mesh));
  assert.ok(fuerte.vilDensity > 3.5);
  // El haz de 0,5° a 195 km pasa a ~3,9 km.
  assert.ok(Math.abs(beamHeight(195) - 3940) < 50);
});

test('núcleos del OHMC: cada uno con su contorno, y el granizo estimado con isotermas', () => {
  const cores = parseTopsFeatures(JSON.parse(readFileSync(fx('webmet/tops-cores-features-real.json'), 'utf8')));
  assert.ok(cores.every((c) => c.ring && c.ring.length >= 3));
  const n = 46 * 36;
  const grid: IsoGrid = {
    run: '2026-12-17T12:00:00.000Z',
    valid: '2026-12-17T15:00:00.000Z',
    west: -80,
    north: -15,
    step: 1,
    ni: 36,
    nj: 46,
    h0: new Float32Array(n).fill(4000),
    hm20: new Float32Array(n).fill(7200),
    ground: new Float32Array(n).fill(20),
    surfw: new Float32Array(n),
    areape: new Float32Array(n),
    areane: new Float32Array(n),
    tlow: new Float32Array(n),
    ttrop: new Float32Array(n),
    u250: new Float32Array(n).fill(NaN),
    v250: new Float32Array(n).fill(NaN),
  };
  assert.deepEqual(isoAt(grid, -60.4, -34), { h0: 4000, hm20: 7200, ground: 20 });
  assert.equal(isoAt(grid, -40, -34), null);
  const records = [{ radar: 'RMA2', time: '2026-12-17T15:50:12.000Z', strategy: '0315', vol: '01', cores }];
  addHail(records, [{ code: 'RMA2', lat: -34.801, lon: -58.516 }], grid);
  const h = cores[0].hail!;
  assert.equal(cores[0].maxDbz, 55);
  assert.equal(h.top, 8793 + 20);
  assert.ok(h.poh > 0.5 && h.poh <= 1, String(h.poh));
  assert.ok(cores.every((c) => c.hail && c.hail.poh >= 0 && c.hail.poh <= 1 && c.hail.mesh >= 0));
});
