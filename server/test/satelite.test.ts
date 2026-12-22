import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cosZenith } from '../../shared/sol.ts';
import { SAT_GRID, VIS_GRID, irColor, irEnhanced, satCode, satTemp, visBright, visCode } from '../../shared/satelite.ts';
import { decodePngRgba } from '../png.ts';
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
  assert.deepEqual(irEnhanced(-59), [255, 225, 31, 255]);
  assert.equal(irEnhanced(25)[3], 0);
  assert.deepEqual(irEnhanced(-120), irEnhanced(-110));
});

test('archivos: carpeta por hora y id de la imagen', () => {
  assert.equal(cmiPrefix(Date.UTC(2026, 11, 17, 23, 5), 'C13'), 'ABI-L2-CMIPF/2026/351/23/OR_ABI-L2-CMIPF-M6C13');
  assert.equal(frameId('x/OR_ABI-L2-CMIPF-M6C13_G19_s20263512300213_e1_c1.nc'), '20263512300');
});

test('foto: temperatura, brillo visible y cuánto es de día', async () => {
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
    const t = s.tile('foto', id, 5, 10, 18);
    assert.equal(t.status, 200);
    const im = decodePngRgba(t.body!)!, en = (fila: number) => im.rgba[(fila * 256 + 128) * 4];
    assert.deepEqual([im.width, im.height], [256, 768]);
    assert.ok(Math.abs(satTemp(en(128)) - 213) < 0.5);
    // Cuánto pesa lo visible: de día todo, de noche nada.
    assert.equal(en(640), id === f[1].id ? 255 : 0);
    if (id === f[1].id) assert.ok(en(384) > 200);
  }
  assert.equal(s.tile('foto', f[0].id, 5, 0, 0).status, 204);
  assert.equal(s.tile('foto', 'nada', 5, 10, 18).status, 404);
});

test('nubes: busca en todas las horas, sin saltear ninguna', async () => {
  const asked: string[] = [];
  const up = { text: async (u: string) => (asked.push(u), ''), bytes: async () => new Uint8Array() };
  const s = new GoesSat(up, { ir: async () => new Uint8Array(), vis: async () => new Uint8Array() });
  await s.refresh(Date.UTC(2026, 11, 18, 2, 3));
  const hours = new Set(asked.filter((u) => u.includes('C13')).map((u) => /\/(\d{2})\/OR_/.exec(u)![1]));
  assert.deepEqual([...hours].sort(), ['00', '01', '02', '23']);
});

test('vapor de agua: se baja solo cuando alguien lo pide, y pinta seco y húmedo distinto', async () => {
  const key = (b: string, n: number, h = String(n).padStart(2, '0')) => `ABI-L2-CMIPF/2026/351/${h}/OR_ABI-L2-CMIPF-M6${b}_G19_s2026351${h}00213_e2026351${h}09522_c2026351${h}10000.nc`;
  const asked: string[] = [];
  const up = { text: async (u: string) => (asked.push(u), u.includes('C09') ? `<Key>${key('C09', 3)}</Key>` : u.includes('C13') ? `<Key>${key('C13', 3)}</Key>` : ''), bytes: async () => new Uint8Array() };
  const ir = new Uint8Array(SAT_GRID.W * SAT_GRID.H).fill(satCode(280));
  // Mitad oeste seca (−15 °C), mitad este húmeda (−60 °C).
  const wv = new Uint8Array(ir.length);
  for (let k = 0; k < wv.length; k++) wv[k] = satCode(k % SAT_GRID.W < SAT_GRID.W / 2 ? 258 : 213);
  let wvCalls = 0;
  const s = new GoesSat(up, { ir: async () => ir, vis: async () => new Uint8Array(), wv: async () => (wvCalls++, wv) });
  const t = Date.UTC(2026, 11, 17, 3, 30);
  await s.refresh(t);
  assert.equal(wvCalls, 0, 'sin pedirlo no se baja');
  assert.ok(!asked.some((u) => u.includes('C09')));
  const id = s.frames().frames[0].id;
  assert.equal(s.tile('wv', id, 5, 10, 18).status, 404);
  await s.wantVapor(t + 1000);
  assert.equal(wvCalls, 1);
  assert.equal(s.frames().frames[0].wv, true);
  assert.ok(Math.abs(s.vaporValue(id, -74, -30)! + 15) < 0.5);
  assert.ok(Math.abs(s.vaporValue(id, -50, -30)! + 60) < 0.5);
  const dry = s.tile('wv', id, 6, 18, 37), wet = s.tile('wv', id, 6, 23, 37);
  assert.equal(dry.status, 200);
  assert.equal(wet.status, 200);
  assert.notDeepEqual(dry.body, wet.body);
});

test('tope que se enfría: promedio en un cuadrado de ~10 km, esta imagen menos la de 10 min antes', async () => {
  const key = (n: number, m: number, h = String(n).padStart(2, '0'), mm = String(m).padStart(2, '0')) => `ABI-L2-CMIPF/2026/351/${h}/OR_ABI-L2-CMIPF-M6C13_G19_s2026351${h}${mm}213_e2026351${h}${mm}522_c2026351${h}${mm}599.nc`;
  const up = { text: async (u: string) => (u.includes('C13') && u.includes('/03/') ? `<Key>${key(3, 0)}</Key><Key>${key(3, 10)}</Key>` : ''), bytes: async () => new Uint8Array() };
  // 03:00 a −40 °C; 03:10 a −52 °C: se enfrió 12 °C.
  const s = new GoesSat(up, { ir: async (_u: string, t: number) => new Uint8Array(SAT_GRID.W * SAT_GRID.H).fill(satCode(new Date(t).getUTCMinutes() === 10 ? 221 : 233)), vis: async () => new Uint8Array() });
  await s.refresh(Date.UTC(2026, 11, 17, 3, 25));
  for (let i = 0; i < 20 && s.frames().frames.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  const f = s.frames().frames;
  assert.equal(f.length, 2);
  const tr = s.topTrend(f[1].id, -63, -33)!;
  assert.equal(tr.minutes, 10);
  assert.ok(Math.abs(tr.dC + 12) < 1, JSON.stringify(tr));
  // La primera no tiene anterior.
  assert.equal(s.topTrend(f[0].id, -63, -33), null);
});

