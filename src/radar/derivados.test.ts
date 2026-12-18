import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtRate, hailWord, hdr, logPos, rainRate, rateWord, RR_MIN, HAIL_CAP_DBZ , azShearField, divWord, srvField, rotWord, ROT_RANGE } from './derivados.ts';

test('rainRate: Z-R convectiva y Marshall-Palmer', () => {
  // 53 dBZ con Z = 300·R^1.4 ≈ 104 mm/h (el tope clásico del WSR-88D).
  assert.ok(Math.abs(rainRate(53, 'conv', true) - 104) < 2);
  // 30 dBZ: MP da ~2,7 mm/h, convectiva ~2,8.
  assert.ok(Math.abs(rainRate(30, 'mp', true) - 2.73) < 0.1);
  assert.ok(rainRate(40, 'conv', true) > rainRate(30, 'conv', true));
});

test('rainRate: el tope de granizo frena por encima de 53 dBZ', () => {
  assert.equal(rainRate(65, 'conv', true), rainRate(HAIL_CAP_DBZ, 'conv', true));
  assert.ok(rainRate(65, 'conv', false) > rainRate(65, 'conv', true));
});

test('escala logarítmica y textos', () => {
  assert.equal(logPos(RR_MIN, RR_MIN, 150), 0);
  assert.equal(logPos(150, RR_MIN, 150), 1);
  assert.ok(logPos(1, RR_MIN, 150) > 0.3);
  assert.equal(typeof fmtRate(12.34), 'string');
  assert.notEqual(rateWord(1), rateWord(60));
});

test('HDR: lluvia fuerte sin señal, granizo con señal', () => {
  // Lluvia de 50 dBZ con gotas grandes (ZDR 3 dB): f = 60 → HDR −10, sin señal.
  assert.ok(hdr(50, 3) < 0);
  // 60 dBZ con ZDR 0 (granizo que rueda): HDR +33.
  assert.equal(hdr(60, 0), 33);
  // Tramo intermedio: ZDR 1 → f = 46.
  assert.equal(hdr(50, 1), 4);
  assert.notEqual(hailWord(5), hailWord(25));
});

test('campo de HDR: un pico suelto de ZDR no da señal; un núcleo con ZDR bajo da una zona continua', async () => {
  const { hdrField } = await import('./derivados.ts');
  const w = 9, h = 9;
  const z = new Float32Array(w * h).fill(50);
  const d = new Float32Array(w * h).fill(2.5); // lluvia fuerte: gotas grandes
  d[4 * w + 4] = -0.5; // un píxel de ruido con ZDR negativo
  let f = hdrField(z, d, w, h, 45);
  assert.ok([...f].every((v) => v < 0), 'sin señal por un solo píxel');
  // Núcleo de 5×5 con 60 dBZ y ZDR ~0: señal en todo el núcleo.
  for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) (z[y * w + x] = 60), (d[y * w + x] = 0.2);
  f = hdrField(z, d, w, h, 45);
  let n = 0;
  for (let y = 3; y <= 5; y++) for (let x = 3; x <= 5; x++) if (f[y * w + x] > 10) n++;
  assert.equal(n, 9);
});

test('rotación (AzShear): un vórtice horario (ciclónico en el sur) da positivo; antihorario, nada; con «las dos», ambos', () => {
  // Píxeles de ~1 km, como las teselas de zoom 7 de 256 px (acá 64 px a zoom 9).
  const g = { z: 9, x: 168, y: 304, lat: 0, lon: 0 };
  const w = 64, h = 64;
  const n = w * 2 ** g.z;
  const lonOf = (px: number) => ((g.x * w + px + 0.5) / n) * 360 - 180;
  const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (g.y * h + py + 0.5)) / n))) * 180) / Math.PI;
  // Radar 60 km al oeste del centro de la tesela.
  const cLon = lonOf(32), cLat = latOf(32);
  const radar = { ...g, lat: cLat, lon: cLon - 60 / (111.32 * Math.cos((cLat * Math.PI) / 180)) };
  const field = (sign: 1 | -1) => {
    const v = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const ex = (lonOf(x) - cLon) * 111.32 * Math.cos((cLat * Math.PI) / 180), ny = (latOf(y) - cLat) * 110.57;
        const rr = Math.hypot(ex, ny);
        // Rankine: sólido hasta 3 km, después cae como 1/r. Horario: viento (ny, −ex)·ω.
        const k = (rr < 3 ? 1 : 9 / (rr * rr)) * 6 * sign; // ω ≈ 6 m/s por km
        const ue = k * ny, vn = -k * ex;
        const rx = (lonOf(x) - radar.lon) * 111.32 * Math.cos((cLat * Math.PI) / 180), ry = (latOf(y) - radar.lat) * 110.57;
        const rd = Math.hypot(rx, ry);
        v[y * w + x] = (ue * rx + vn * ry) / rd;
      }
    return v;
  };
  const center = (f: Float32Array) => f[32 * w + 32];
  const cw = azShearField(field(1), null, w, h, radar);
  // Núcleo sólido: AzShear = ω = 6 × 10⁻³ s⁻¹.
  assert.ok(Math.abs(center(cw) - 6) < 0.5, `horario → ciclónica de ~6, dio ${center(cw)}`);
  const ccw = azShearField(field(-1), null, w, h, radar);
  assert.ok(center(ccw) < 0, 'antihorario → negativo (no se pinta como ciclónica)');
  assert.ok(azShearField(field(-1), null, w, h, radar, -Infinity, true)[32 * w + 32] > 5);
  // Sin eco: no se calcula.
  const z = new Float32Array(w * h).fill(5);
  assert.ok(Number.isNaN(azShearField(field(1), z, w, h, radar, 15)[32 * w + 32]));
});

test('divergencia: un reventón (aire que sale del centro) da positivo; una convergencia no se pinta', () => {
  const g = { z: 9, x: 168, y: 304, lat: 0, lon: 0 };
  const w = 64, h = 64;
  const n = w * 2 ** g.z;
  const lonOf = (px: number) => ((g.x * w + px + 0.5) / n) * 360 - 180;
  const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (g.y * h + py + 0.5)) / n))) * 180) / Math.PI;
  const cLon = lonOf(32), cLat = latOf(32);
  const kx = 111.32 * Math.cos((cLat * Math.PI) / 180);
  const radar = { ...g, lat: cLat, lon: cLon - 50 / kx };
  const field = (sign: 1 | -1) => {
    const v = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const ex = (lonOf(x) - cLon) * kx, ny = (latOf(y) - cLat) * 110.57;
        const rr = Math.hypot(ex, ny);
        // Salida radial desde el centro: crece hasta 3 km (5 m/s por km) y después cae.
        const k = (rr < 3 ? 1 : 9 / (rr * rr)) * 5 * sign;
        const ue = k * ex, vn = k * ny;
        const rx = (lonOf(x) - radar.lon) * kx, ry = (latOf(y) - radar.lat) * 110.57;
        const rd = Math.hypot(rx, ry);
        v[y * w + x] = (ue * rx + vn * ry) / rd;
      }
    return v;
  };
  const out = azShearField(field(1), null, w, h, radar, -Infinity, false, 'div');
  assert.ok(Math.abs(out[32 * w + 32] - 5) < 0.6, `divergencia ~5, dio ${out[32 * w + 32]}`);
  assert.ok(Number.isNaN(azShearField(field(-1), null, w, h, radar, -Infinity, false, 'div')[32 * w + 32]));
  // La misma salida de aire no es rotación.
  assert.ok(Math.abs(azShearField(field(1), null, w, h, radar)[32 * w + 32]) < 0.6);
  assert.notEqual(divWord(4), divWord(16));
});

test('SRV: si todo el aire va con la tormenta, la velocidad relativa es ~0', () => {
  const g = { z: 9, x: 168, y: 304, lat: 0, lon: 0 };
  const w = 32, h = 32;
  const n = w * 2 ** g.z;
  const lonOf = (px: number) => ((g.x * w + px + 0.5) / n) * 360 - 180;
  const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (g.y * h + py + 0.5)) / n))) * 180) / Math.PI;
  const radar = { ...g, lat: latOf(16) - 0.4, lon: lonOf(16) - 0.4 };
  const kx = 111.32 * Math.cos((radar.lat * Math.PI) / 180);
  const m: [number, number] = [10, 4];
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = (lonOf(x) - radar.lon) * kx, no = (latOf(y) - radar.lat) * 110.57;
      v[y * w + x] = (m[0] * e + m[1] * no) / Math.hypot(e, no) + (x === 16 && y === 16 ? 7 : 0);
    }
  const s = srvField(v, w, h, radar, m);
  assert.ok(Math.abs(s[3 * w + 3]) < 0.2, `~0, dio ${s[3 * w + 3]}`);
  assert.ok(Math.abs(s[16 * w + 16] - 7) < 0.2, 'lo propio de la tormenta queda');
});

test('palabras de rotación y divergencia: escala calibrada con MRMS (3 · 4 · 6 · 8)', () => {
  assert.equal(rotWord(3.5), 'rotación débil');
  assert.equal(rotWord(4), 'rotación moderada');
  assert.equal(rotWord(6.5), 'rotación fuerte');
  assert.equal(rotWord(8), 'rotación muy fuerte');
  assert.match(divWord(7), /fuerte: posibles ráfagas/);
  assert.match(divWord(9), /reventón/);
  assert.deepEqual(ROT_RANGE, [3, 12]);
});

test('rotación: una tesela donde casi todo da «moderada» o más (ruido, interferencia) no se pinta', () => {
  // Tesela de zoom 7 de 256 px (~1 km), como las de WebMet, con el radar de Paraná adentro.
  const w = 256, h = 256;
  const g = { z: 7, x: 42, y: 75, lat: -31.85, lon: -60.54 };
  // Giros chicos por todos lados: el 15 % de los píxeles da ≥ 4 (en tormentas reales, como mucho 1,5 %).
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = 20 * Math.sin((2 * Math.PI * x) / 16) * Math.sin((2 * Math.PI * y) / 16);
  assert.ok(azShearField(v, null, w, h, g).every((u) => Number.isNaN(u)), 'ruido → nada');
  // Una velocidad pareja (sin giro) sí se calcula: da ~0 y no se borra.
  assert.ok(azShearField(new Float32Array(w * h).fill(5), null, w, h, g).some((u) => !Number.isNaN(u)));
});
