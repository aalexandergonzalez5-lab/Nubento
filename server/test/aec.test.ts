import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeGrib2 } from '../providers/gfs/grib2.ts';

// Humedad relativa a 10 hPa del IFS de ECMWF (datos abiertos, CC BY 4.0), corrida 18/12/2026 00 UTC + 12 h,
// empaquetada con CCSDS (plantilla 5.42). Valores de referencia leídos con ecCodes 2.50.2 de ECMWF.
const REF = { n: 1038240, sum: 2864018.675863743, min: 0.005862012505531311, max: 40.50586201250553, at: { 0: 26.50586201250553, 1: 26.50586201250553, 1000: 26.50586201250553, 123456: 6.505862012505531, 500000: 0.005862012505531311, 1038239: 0.005862012505531311 } };

test('GRIB2 con compresión CCSDS (ECMWF): igual que ecCodes', () => {
  const f = decodeGrib2(new Uint8Array(readFileSync(new URL('./fixtures/ecmwf-aec-r.grib2', import.meta.url))));
  assert.equal(f.values.length, REF.n);
  assert.equal(f.ni * f.nj, REF.n);
  let sum = 0, min = Infinity, max = -Infinity;
  for (const v of f.values) (sum += v), (min = Math.min(min, v)), (max = Math.max(max, v));
  assert.ok(Math.abs(sum - REF.sum) / REF.sum < 1e-6, `suma ${sum}`);
  assert.ok(Math.abs(min - REF.min) < 1e-5 && Math.abs(max - REF.max) < 1e-4);
  for (const [i, v] of Object.entries(REF.at)) assert.ok(Math.abs(f.values[Number(i)] - v) < 1e-4, `punto ${i}`);
});

test('CCSDS: parar antes da lo mismo en lo decodificado y NaN después; el corte regional deja la zona', async () => {
  const { regionLimit } = await import('../providers/modelos/region.ts');
  const buf = new Uint8Array(readFileSync(new URL('./fixtures/ecmwf-aec-r.grib2', import.meta.url)));
  const full = decodeGrib2(buf).values;
  const part = decodeGrib2(buf, regionLimit);
  const lim = regionLimit(part);
  // 0,25° de 90° N a 60° S: filas 0..600 más margen.
  assert.equal(lim, 603 * 1440);
  for (let i = 0; i < lim; i += 997) assert.equal(part.values[i], full[i]);
  assert.equal(part.values[lim - 1], full[lim - 1]);
  assert.ok(Number.isNaN(part.values[lim]));
});
