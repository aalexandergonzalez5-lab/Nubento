import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RR_GRID, RR_HI, rrCode, rrValue, rainWord } from '../../shared/lluvia.ts';
import { hourDir, idTime, rrId, SatRainNoaa } from '../providers/lluvia/index.ts';
import { decodePngRgba } from '../png.ts';

const N = RR_GRID.W * RR_GRID.H;
const END = Date.UTC(2026, 11, 22, 14, 0);
const keyOf = (t: number) => {
  const s = new Date(t).toISOString().replace(/\D/g, '').slice(0, 12);
  return `${hourDir(t)}RRQPE-INST-GLB-5_v1r1_blend_s${s}000_e${s}599_c${s}599.nc`;
};
/** NOAA de mentira: una imagen cada 10 min hasta END. `falta`: horas que no publicó. */
const up = (falta: (t: number) => boolean = () => false) => ({
  text: async (u: string) => {
    const dir = u.split('prefix=')[1];
    let x = '';
    for (let t = END - 30 * 3600_000; t <= END; t += 600_000) if (hourDir(t) === dir && !falta(t)) x += `<Key>${keyOf(t)}</Key>`;
    return x;
  },
  bytes: async () => new Uint8Array(),
});
/** Celda de un punto. */
const at = (lon: number, lat: number) => Math.floor((RR_GRID.n - lat) / RR_GRID.step) * RR_GRID.W + Math.floor((lon - RR_GRID.w) / RR_GRID.step);
const P = [-60.01, -34.01] as const;
const settle = async (r: SatRainNoaa, n: number) => {
  for (let i = 0; i < 400 && r.status.items < n; i++) await new Promise((k) => setTimeout(k, 20));
};

test('códigos de lluvia: ida y vuelta con menos de 2 % de error', () => {
  for (const v of [0.1, 0.7, 5, 33, 120, 480]) assert.ok(Math.abs(rrValue(rrCode(v)) - v) / v < 0.02, String(v));
  assert.equal(rrCode(NaN), 0);
  assert.equal(rrValue(rrCode(0)), 0);
  assert.equal(rrCode(9999), 255);
  assert.ok(Math.abs(rrValue(255) - RR_HI) < 1);
  assert.equal(rainWord(0), 'sin lluvia estimada');
  assert.equal(rainWord(12), 'lluvia fuerte');
});

test('lluvia: nombre del archivo, historia, valor en un punto y disco', async () => {
  assert.equal(rrId(keyOf(END)), '202612221400');
  assert.equal(idTime('202612221400'), END);
  const g = new Uint8Array(N).fill(1);
  g[at(...P)] = rrCode(12);
  g[0] = 0;
  const dir = await mkdtemp(join(tmpdir(), 'lluvia-'));
  let reads = 0;
  const make = () => new SatRainNoaa({ up: up(), read: async () => (reads++, g), dir, hours: 2 });
  const r = make();
  await r.refresh(END + 60_000);
  assert.equal(r.newest(), '202612221400');
  await settle(r, 12);
  assert.equal((await r.frames('lluvia', 60)).frames.length, 7);
  assert.ok(Math.abs(r.value('202612221400', ...P)! - 12) < 0.3);
  assert.equal(r.value('202612221400', -60.5, -34), 0);
  assert.equal(r.value('202612221400', -75.999, -18.001), null, 'sin dato');
  assert.equal(r.value('202612221400', 0, 0), null, 'fuera de la región');
  // La hora que se mira: la última hasta 5 min después; muy vieja no se inventa.
  assert.equal(r.at(END - 3 * 60_000), '202612221400');
  assert.equal(r.at(END - 7 * 60_000), '202612221350');
  assert.equal(r.at(END + 60 * 60_000), null);
  const f = r.strongest(-60.1, -34, 20, END)!;
  assert.ok(Math.abs(f.mmh - 12) < 0.3 && f.km > 7 && f.km < 10);
  assert.equal(r.strongest(-61, -34, 20, END), null);
  const nu = r.nucleo(-60.1, -34, END)!;
  assert.ok(nu.mmh > 10 && nu.media > 10 && nu.ancho > 0 && nu.ancho < 10);
  assert.equal(r.nucleo(-60.1, -34, END - 48 * 3600_000), null);
  assert.ok((await readdir(dir)).filter((x) => x.endsWith('.bin')).length >= 12);
  const before = reads;
  assert.ok(before <= 13, `una lectura por imagen (${before})`);
});

test('acumulados: 1 y 3 h suman lo que cae; si faltan imágenes lo dicen', async () => {
  const g = new Uint8Array(N).fill(1);
  g[at(...P)] = rrCode(6);
  // Las estaciones miden la mitad de lo que dice el satélite.
  const pluvios = Array.from({ length: 70 }, () => ({ lon: P[0], lat: P[1], mm: 72 }));
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) g[at(P[0] + x * 0.02, P[1] + y * 0.02)] = rrCode(6);
  const solo = new SatRainNoaa({ up: up((t) => t < END - 2 * 3600_000), read: async () => g, pluvios: () => pluvios });
  await solo.refresh(END + 60_000);
  await settle(solo, 13);
  assert.equal((await solo.frames('acum1')).frames.length, 0, 'sin el día completo no se puede ajustar: no se muestra');
  const sin = new SatRainNoaa({ up: up(), read: async () => g });
  await sin.refresh(END + 60_000);
  await settle(sin, 144);
  assert.equal((await sin.frames('acum24')).frames.length, 0, 'sin estaciones tampoco');
  const r = new SatRainNoaa({ up: up((t) => t > END - 2 * 3600_000 && t < END - 90 * 60_000), read: async () => g, pluvios: () => pluvios });
  await r.refresh(END + 60_000);
  await settle(r, 142);
  const a = await r.frames('acum1');
  assert.equal(a.frames[0].coverage, 1);
  assert.equal(a.frames[0].pluvios, 70);
  assert.equal((await r.frames('acum3')).frames[0].coverage, 0.89);
  assert.ok(Math.abs(r.factor(...P, END + 60_000)! - 0.5) < 0.02);
  const s = r.sums(...P);
  assert.ok(Math.abs(s['1']! - 3) < 0.2, String(s['1']));
  assert.ok(Math.abs(s['3']! - 8) < 0.5, String(s['3']));
  assert.ok(Math.abs(s['24']! - 71) < 3, String(s['24']));
  assert.equal(r.tile('acum1', a.frames[0].id, 7, 42, 76).status, 200);
});

test('teselas: el gris es el código, y alejado una celda fuerte no se pierde', async () => {
  const g = new Uint8Array(N).fill(1);
  g[at(...P)] = 200;
  const r = new SatRainNoaa({ up: up(), read: async () => g, hours: 1 });
  await r.refresh(END + 60_000);
  for (const z of [3, 5, 7]) {
    const n = 2 ** z, la = (P[1] * Math.PI) / 180;
    const x = Math.floor(((P[0] + 180) / 360) * n), y = Math.floor(((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n);
    const t = r.tile('lluvia', '202612221400', z, x, y);
    assert.equal(t.status, 200, `zoom ${z}`);
    const px = decodePngRgba(t.body!)!.rgba;
    let max = 0;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i]);
    assert.equal(max, 200, `zoom ${z}`);
  }
  assert.equal(r.tile('lluvia', '202612221400', 7, 0, 0).status, 204);
  assert.equal(r.tile('lluvia', '202001010000', 7, 42, 77).status, 404);
});
