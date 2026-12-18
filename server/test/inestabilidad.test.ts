import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capeColor, liWord } from '../../shared/inestabilidad.ts';
import { DSI_GRID } from '../providers/goes/abi.ts';
import { dsiPrefix, SatDsi } from '../providers/goes/dsi.ts';

test('inestabilidad: carpeta por hora del producto DSI', () => {
  assert.equal(dsiPrefix(Date.UTC(2026, 11, 18, 3, 40)), 'ABI-L2-DSIF/2026/352/03/OR_ABI-L2-DSIF-M6');
});

test('inestabilidad (DSI de NOAA): valor en un punto, sin dato con nubes y tesela pintada solo donde hay CAPE', async () => {
  const key = 'ABI-L2-DSIF/2026/352/03/OR_ABI-L2-DSIF-M6_G19_s20263520330214_e20263520339522_c20263520340349.nc';
  const up = { text: async (u: string) => (u.includes('/03/') ? `<Key>${key}</Key>` : ''), bytes: async () => new Uint8Array() };
  const n = DSI_GRID.W * DSI_GRID.H;
  // Mitad oeste: 2500 J/kg y LI −7; mitad este: nubes (sin dato).
  const f = new Float32Array(2 * n).fill(NaN);
  for (let k = 0; k < n; k++)
    if (k % DSI_GRID.W < DSI_GRID.W / 2) {
      f[k] = 2500;
      f[n + k] = -7;
    }
  let reads = 0;
  const d = new SatDsi(up, async () => (reads++, new Uint8Array(f.buffer)));
  await d.refresh(Date.UTC(2026, 11, 18, 3, 45));
  assert.equal(d.info().id, '20263520330');
  assert.deepEqual(d.value(-74, -30), { cape: 2500, li: -7, id: '20263520330', time: '2026-12-18T03:30:21.400Z' });
  assert.equal(d.value(-50, -30), null);
  // El mismo archivo no se vuelve a bajar.
  await d.refresh(Date.UTC(2026, 11, 18, 3, 47));
  assert.equal(reads, 1);
  assert.equal(d.tile('20263520330', 5, 9, 18).status, 200);
  assert.equal(d.tile('otra', 5, 9, 18).status, 404);
  assert.equal(d.tile('20263520330', 5, 0, 0).status, 204);
  assert.equal(liWord(-7), 'muy inestable');
  assert.equal(liWord(2), 'estable');
  assert.equal(capeColor(50)[3], 0);
  assert.ok(capeColor(3000)[3] > capeColor(200)[3]);
});
