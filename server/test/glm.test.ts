import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GlmFeed, fileTimes, hourPrefix, listKeys } from '../providers/glm/index.ts';
import { REGION, epochOf, parseGlm, unpack } from '../providers/glm/parse.ts';

// Archivo real de GOES-19 (NOAA, dominio público): GLM-L2-LCFA/2026/351/01/OR_GLM-L2-LCFA_G19_s20263510159400_e20263510200000_c20263510200020.nc
const KEY = 'GLM-L2-LCFA/2026/351/01/OR_GLM-L2-LCFA_G19_s20263510159400_e20263510200000_c20263510200020.nc';
const sample = () => new Uint8Array(readFileSync(new URL('./fixtures/OR_GLM-L2-LCFA_G19_s20263510159400_sample.nc', import.meta.url)));

test('nombres y carpetas del bucket', () => {
  const t = fileTimes(KEY)!;
  assert.equal(new Date(t.start).toISOString(), '2026-12-17T01:59:40.000Z');
  assert.equal(new Date(t.end).toISOString(), '2026-12-17T02:00:00.000Z');
  assert.equal(hourPrefix(Date.parse('2026-12-17T02:10:00Z')), 'GLM-L2-LCFA/2026/351/02/');
  assert.equal(hourPrefix(Date.parse('2026-01-01T00:00:00Z')), 'GLM-L2-LCFA/2026/001/00/');
  assert.deepEqual(listKeys('<Key>a/x.nc</Key><Key>a/y.txt</Key>'), ['a/x.nc']);
});

test('desempaquetado CF: escala, sin signo y relleno', () => {
  const v = unpack([1, -1, -2], { scale_factor: { value: new Float32Array([0.5]) }, add_offset: { value: new Float32Array([1]) }, _FillValue: { value: new Int16Array([-1]) }, _Unsigned: { value: 'true' } });
  assert.equal(v[0], 1.5);
  assert.ok(Number.isNaN(v[1]));
  assert.equal(v[2], 65534 * 0.5 + 1);
  assert.equal(new Date(epochOf('seconds since 2026-12-17 01:59:40.000')).toISOString(), '2026-12-17T01:59:40.000Z');
});

test('lee rayos reales dentro de la región y del intervalo del archivo', async () => {
  const fs = await parseGlm(sample());
  assert.ok(fs.length > 0, 'esa noche había tormentas en el centro del país');
  const t = fileTimes(KEY)!;
  for (const f of fs) {
    assert.ok(f.lon >= REGION.w && f.lon <= REGION.e && f.lat >= REGION.s && f.lat <= REGION.n);
    assert.ok(f.t >= t.start - 1000 && f.t <= t.end + 1000, new Date(f.t).toISOString());
    assert.ok(f.energyFj > 0);
  }
});

test('GlmFeed: baja solo lo nuevo y arma la ventana', async () => {
  const now = Date.parse('2026-12-17T02:01:00Z');
  const calls: string[] = [];
  const keys = ['GLM-L2-LCFA/2026/351/01/OR_GLM-L2-LCFA_G19_s20263510130000_e20263510130200_c1.nc', KEY];
  const feed = new GlmFeed(
    {
      text: async (u) => (calls.push(u), u.includes('/01/') ? keys.map((k) => `<Key>${k}</Key>`).join('') : ''),
      bytes: async (u) => (calls.push(u), new Uint8Array()),
    },
    async () => [{ lon: -66, lat: -33, t: now - 90_000, energyFj: 30 }, { lon: -65, lat: -34, t: now - 25 * 60_000, energyFj: 5 }],
  );
  await feed.refresh(now);
  const files = calls.filter((c) => c.endsWith('.nc'));
  assert.equal(files.length, 2);
  const r = feed.snapshot(15);
  assert.equal(r.latest, '2026-12-17T02:00:00.000Z');
  assert.ok(r.flashes.length >= 1 && r.flashes.every((f) => f[2] <= 15 * 60));
  assert.deepEqual(r.flashes[0], [-66, -33, 30, 30]);
  // Los dos archivos están separados por media hora: lo cubierto sin huecos es solo el último.
  assert.equal(r.coveredFrom, '2026-12-17T01:59:40.000Z');
  // Antes de 20 s no se vuelve a pedir nada.
  await feed.refresh(now + 5000);
  assert.equal(calls.filter((c) => c.endsWith('.nc')).length, 2);
});

// Pedazos reales del GLM (NOAA, dominio público) del 18/12/2026 12:39:00–12:39:40 UTC sobre Entre Ríos, recortados a
// lat −33,5…−29,5, lon −61…−57 (tiempo en ms, lat/lon a 4 decimales).
test('megarrayo real: une los rayos que el LCFA corta en 101 pedazos y mide 169,6 km', async () => {
  const { longFlashes, MEGA_KM } = await import('../providers/glm/largos.ts');
  const raw = JSON.parse(readFileSync(new URL('./fixtures/glm-pedazos-2026-12-18-1239.json', import.meta.url), 'utf8')) as { key: string; t: number[]; lat: number[]; lon: number[]; fid: number[] }[];
  const sets = raw.map((r) => ({ key: r.key, g: { t: Float64Array.from(r.t), lat: Float32Array.from(r.lat), lon: Float32Array.from(r.lon), fid: Uint16Array.from(r.fid) } }));
  const [top] = longFlashes(sets);
  assert.ok(top.km >= MEGA_KM);
  assert.ok(Math.abs(top.km - 169.6) < 1, String(top.km));
  assert.ok(Math.abs((top.t1 - top.t0) / 1000 - 4.2) < 0.1);
  assert.equal(top.parts, 13);
  assert.equal(top.edges.length, top.pts.length - 1);
});

test('megarrayo: dos que caen pegados a la vez se miden aparte; el que da un salto queda en duda', async () => {
  const { longFlashes } = await import('../providers/glm/largos.ts');
  const { HUECO_KM, kmEntre } = await import('../../shared/rayos.ts');
  const KM = 111.2 * Math.cos((32 * Math.PI) / 180), T0 = 1e12;
  /** Avanza de `de` a `a` (km hacia el este) en pasos de 5 km y 60 ms; el LCFA lo corta cada 10 pedazos. */
  const rayo = (id: number, de: number, a: number, t: number) => Array.from({ length: Math.abs(a - de) / 5 + 1 }, (_, i) => ({ t: T0 + t + i * 60, lat: -32, lon: -60 + (de + Math.sign(a - de) * i * 5) / KM, fid: id + Math.floor(i / 10) }));
  const medir = (...xs: ReturnType<typeof rayo>[]) => {
    const g = xs.flat();
    return longFlashes([{ key: 'a', g: { t: Float64Array.from(g, (x) => x.t), lat: Float32Array.from(g, (x) => x.lat), lon: Float32Array.from(g, (x) => x.lon), fid: Uint16Array.from(g, (x) => x.fid) } }]);
  };
  // Uno solo, cortado en tres por el satélite.
  const [uno, ...mas] = medir(rayo(1, 0, 140, 0));
  assert.equal(mas.length, 0);
  assert.ok(Math.abs(uno.km - 140) < 1 && uno.parts === 3 && !uno.junto && !uno.salto);
  assert.ok(uno.edges.every(([i, j]) => kmEntre(uno.pts[i], uno.pts[j]) < HUECO_KM), 'sin tramos rectos inventados');
  // Otro nace a 250 km y se le viene encima hasta tocarlo.
  const dos = medir(rayo(1, 0, 120, 0), rayo(20, 250, 125, 0));
  assert.deepEqual(dos.map((f) => Math.round(f.km)), [125, 120]);
  assert.ok(dos.every((f) => Math.abs(f.junto! - 250) <= 1));
  // La luz sigue 30 km más adelante: puede ser el mismo, con dudas.
  const [salta] = medir(rayo(1, 0, 60, 0), rayo(20, 90, 140, 750), rayo(40, 75, 75, 900));
  assert.ok(Math.abs(salta.km - 140) < 1 && salta.salto === 30 && !salta.junto);
});
