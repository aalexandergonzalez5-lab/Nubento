import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cosZenith } from '../../shared/sol.ts';
import { SAT_GRID, VIS_GRID, irColor, satCode, satTemp, visBright, visCode } from '../../shared/satelite.ts';
import { scanAngles } from '../providers/goes/abi.ts';
import { GoesSat, cmiPrefix, frameId } from '../providers/goes/index.ts';

test('sol: mediodía alto, medianoche bajo el horizonte (Córdoba, solsticio de verano)', () => {
  // 21-dic, 15:20 UTC ≈ mediodía solar en −64°: el sol casi en el cenit (−31,4° vs −23,4°).
  assert.ok(cosZenith(-31.4, -64.2, Date.UTC(2026, 11, 21, 16, 20)) > 0.98);
  assert.ok(cosZenith(-31.4, -64.2, Date.UTC(2026, 11, 22, 4, 20)) < -0.5);
});

test('abi: el punto bajo el satélite tiene ángulos de barrido 0', () => {
  const p = { H: 35_786_023 + 6_378_137, req: 6_378_137, rpol: 6_356_752.31414, lon0: -75.2 };
  const a = scanAngles(p, 0, -75.2)!;
  assert.ok(Math.abs(a[0]) < 1e-9 && Math.abs(a[1]) < 1e-9);
  assert.equal(scanAngles(p, 0, 120), null, 'del otro lado de la Tierra no se ve');
});

test('códigos: ida y vuelta de temperatura y reflectancia', () => {
  assert.ok(Math.abs(satTemp(satCode(220)) - 220) <= 0.35);
  assert.equal(satCode(NaN), 0);
  assert.ok(Math.abs(visBright(visCode(0.64)) - Math.sqrt(0.64 / 1.2)) < 0.005);
  assert.equal(irColor(20)[3], 0, 'el suelo caliente es transparente');
  assert.ok(irColor(-70)[3] > 200);
});

test('archivos: carpeta por hora y id de la imagen', () => {
  assert.equal(cmiPrefix(Date.UTC(2026, 11, 17, 23, 5), 'C13'), 'ABI-L2-CMIPF/2026/351/23/OR_ABI-L2-CMIPF-M6C13');
  assert.equal(frameId('x/OR_ABI-L2-CMIPF-M6C13_G19_s20263512300213_e1_c1.nc'), '20263512300');
});

test('nubes: de noche sale el infrarrojo, de día el visible, por tema', async () => {
  const key = (b: string, n: number, h = String(n).padStart(2, '0')) => `ABI-L2-CMIPF/2026/351/${h}/OR_ABI-L2-CMIPF-M6${b}_G19_s2026351${h}00213_e2026351${h}09522_c2026351${h}10000.nc`;
  const files = (b: string) => `<Key>${key(b, 3)}</Key><Key>${key(b, 17)}</Key>`;
  const up = { text: async (u: string) => (u.includes('C01') ? files('C01') : files('C13')), bytes: async (u: string) => new TextEncoder().encode(u) };
  // Toda la zona: tope a −60 °C (infrarrojo) y nube brillante (visible).
  const ir = new Uint8Array(SAT_GRID.W * SAT_GRID.H).fill(satCode(213));
  const vis = new Uint8Array(VIS_GRID.W * VIS_GRID.H).fill(visCode(0.9));
  let visCalls = 0;
  const s = new GoesSat(up, { ir: async () => ir, vis: async () => (visCalls++, vis) });
  await s.refresh(Date.UTC(2026, 11, 17, 17, 30));
  // Espera a que se baje lo de atrás (la imagen de las 3 UTC, de noche: sin visible).
  for (let i = 0; i < 20 && s.frames().frames.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  await new Promise((r) => setTimeout(r, 20));
  const f = s.frames().frames;
  assert.deepEqual(f.map((x) => x.vis), [false, true]);
  assert.equal(visCalls, 1, 'de noche no se baja el visible');
  assert.ok(Math.abs(s.value(f[1].id, -64, -31)! + 60) < 0.5);
  for (const id of f.map((x) => x.id)) {
    const dark = s.tile('nubes', id, 5, 10, 18, 'oscuro'), light = s.tile('nubes', id, 5, 10, 18, 'claro');
    assert.equal(dark.status, 200);
    assert.notDeepEqual(dark.body, light.body);
  }
  assert.equal(s.tile('nubes', f[0].id, 5, 0, 0, 'oscuro').status, 204);
  assert.equal(s.tile('nubes', 'nada', 5, 10, 18, 'oscuro').status, 404);
});

test('lluvia por satélite: lo más frío se lleva la lluvia más fuerte, y lo cálido queda seco', async () => {
  const { addPairs, emptyHist, pmmCurve, wetCells, rbOf, rbMid } = await import('../../shared/lluvia-sat.ts');
  // 100 celdas: 10 muy frías (−70 °C), 20 frías (−50 °C), 70 cálidas (+10 °C). Radar: 10 con 30 mm/h, 20 con 3 mm/h, 70 secas.
  const ir = new Uint8Array(100), rain = new Float32Array(100);
  for (let k = 0; k < 100; k++) {
    ir[k] = satCode(k < 10 ? 203 : k < 30 ? 223 : 283);
    // La lluvia en otro orden (el emparejamiento no mira dónde, solo cuánto).
    rain[(k * 37) % 100] = k < 10 ? 30 : k < 30 ? 3 : 0;
  }
  const h = emptyHist();
  assert.equal(addPairs(h, ir, rain), 100);
  assert.equal(wetCells(h, 1), 30);
  const c = pmmCurve(h);
  const near = (a: number, b: number) => Math.abs(a - b) / b < 0.06;
  assert.ok(near(c[satCode(203)], 30), `−70 °C → ${c[satCode(203)]}`);
  assert.ok(near(c[satCode(223)], 3), `−50 °C → ${c[satCode(223)]}`);
  assert.equal(c[satCode(283)], 0);
  // Más frío que lo visto: el valor del más frío (no se extrapola); entre medio, interpolado y en orden.
  assert.equal(c[satCode(190)], c[satCode(203)]);
  const mid = c[satCode(213)];
  assert.ok(mid < c[satCode(203)] && mid > c[satCode(223)]);
  // Celdas sin radar (NaN) no cuentan.
  rain[0] = NaN;
  assert.equal(addPairs(emptyHist(), ir, rain), 99);
  assert.equal(rbOf(0.05), -1);
  assert.ok(near(rbMid(rbOf(10)), 10));
});

test('nubes: busca en todas las horas, sin saltear ninguna', async () => {
  const asked: string[] = [];
  const up = { text: async (u: string) => (asked.push(u), ''), bytes: async () => new Uint8Array() };
  const s = new GoesSat(up, { ir: async () => new Uint8Array(), vis: async () => new Uint8Array() });
  await s.refresh(Date.UTC(2026, 11, 18, 2, 3));
  const hours = new Set(asked.filter((u) => u.includes('C13')).map((u) => /\/(\d{2})\/OR_/.exec(u)![1]));
  assert.deepEqual([...hours].sort(), ['00', '01', '02', '23']);
});
