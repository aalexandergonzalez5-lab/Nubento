import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { ACC_N, ACC_STEP, accColor, accColors, accSrc, accWeights, parseAccSrc } from '../../shared/acumulado.ts';
import { decodePngRgba, encodePngRgba } from '../providers/webmet/png.ts';
import { WebMet } from '../providers/webmet/index.ts';
import { simulatedUpstream } from '../providers/webmet/simulacion.ts';

const MIN = 60_000;

test('acumulado: nombre de la fuente de teselas, ida y vuelta', () => {
  assert.equal(accSrc(1, 'conv', true), 'acum1hconvt');
  assert.deepEqual(parseAccSrc('acum3hmp'), { hours: 3, zr: 'mp', cap: false, qc: false });
  assert.equal(accSrc(24, 'conv', true, true), 'acum24hconvtf');
  assert.equal(parseAccSrc('acum24hconvtf')?.qc, true);
  assert.equal(parseAccSrc('acum2hconv'), null);
  assert.equal(parseAccSrc('dbzh'), null);
});

test('acumulado: paleta lectora con un color distinto por escalón', () => {
  const cs = accColors();
  assert.equal(cs.length, ACC_N);
  assert.equal(new Set(cs).size, ACC_N);
  assert.match(accColor(ACC_N - 1), /^#[0-9a-f]{6}$/);
});

test('acumulado: peso de cada barrido (hasta el anterior, con tope de 15 min y recortado a la ventana)', () => {
  const end = Date.UTC(2026, 11, 17, 18, 0);
  // Barridos cada 9 min durante más de una hora.
  const ts = Array.from({ length: 9 }, (_, i) => end - (8 - i) * 9 * MIN);
  const { w, coverage } = accWeights(ts, 1);
  // El primero (72 min antes) queda fuera; el de 63 min antes, fuera; el de 54 min cuenta desde el inicio (6 min).
  assert.equal(w[0], 0);
  assert.equal(w[1], 0);
  assert.ok(Math.abs(w[2] - 6 / 60) < 1e-9);
  for (let i = 3; i < 9; i++) assert.ok(Math.abs(w[i] - 9 / 60) < 1e-9);
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'suman la hora entera');
  assert.equal(coverage, 1);
  // Un radar caído 40 min: ese hueco cuenta solo 15 min.
  const gap = accWeights([end - 50 * MIN, end - 41 * MIN, end], 1);
  assert.ok(Math.abs(gap.w[2] - 15 / 60) < 1e-9);
  assert.ok(gap.coverage < 0.8);
});

/** PNG con un filtro distinto en cada fila (0 a 4), como los que arma un codificador de verdad. */
function filteredPng(w: number, h: number, rgba: Uint8Array): Buffer {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const f = y % 5;
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const x = rgba[y * stride + i];
      const a = i >= 4 ? rgba[y * stride + i - 4] : 0;
      const b = y > 0 ? rgba[(y - 1) * stride + i] : 0;
      const c = y > 0 && i >= 4 ? rgba[(y - 1) * stride + i - 4] : 0;
      const p = a + b - c;
      const pr = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const pred = [0, a, b, (a + b) >> 1, pr][f];
      raw[y * (stride + 1) + 1 + i] = (x - pred) & 255;
    }
  }
  const base = encodePngRgba(w, h, rgba);
  // Mismo IHDR que el codificador propio, con el IDAT filtrado.
  const ihdr = base.subarray(8, 8 + 25);
  const idat = deflateSync(raw);
  const chunk = Buffer.alloc(12 + idat.length);
  chunk.writeUInt32BE(idat.length, 0);
  chunk.write('IDAT', 4, 'ascii');
  idat.copy(chunk, 8);
  return Buffer.concat([base.subarray(0, 8), ihdr, chunk, Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])]);
}

test('PNG: se lee igual que se escribió, con los cinco filtros de fila', () => {
  const w = 7, h = 10;
  const rgba = new Uint8Array(w * h * 4).map((_, i) => (i * 37 + (i >> 3) * 11) & 255);
  assert.deepEqual(decodePngRgba(encodePngRgba(w, h, rgba))?.rgba, rgba);
  const d = decodePngRgba(filteredPng(w, h, rgba))!;
  assert.equal(d.width, w);
  assert.deepEqual(d.rgba, rgba);
});

test('acumulado en la simulación: suma los barridos de la ventana y 3 h deja más que 1 h', async () => {
  const now = Date.parse('2026-12-16T22:00:00Z');
  const w = new WebMet(simulatedUpstream(() => now), () => now);
  const info = await w.info();
  const acc = info.products.find((p) => p.id === 'acumulado')!;
  assert.equal(acc.encoding?.colors.length, ACC_N);
  const r = await w.framesFor(['RMA14'], 'acumulado'); // en la simulación tiene tormenta a esa hora
  assert.ok(r.frames.length > 0 && r.frames.length <= 3, 'solo los últimos barridos');
  const last = r.frames.at(-1)!;
  assert.ok(last.acc && last.acc['1']!.n >= 5 && last.acc['3']!.n > last.acc['1']!.n);
  const sum = async (src: string) => {
    let total = 0;
    // Las teselas de zoom 7 alrededor del radar.
    const [W, S, E, N] = last.bbox;
    const tx = (lon: number) => Math.floor(((lon + 180) / 360) * 128);
    const ty = (lat: number) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 128);
    const tiles: [number, number][] = [];
    for (let x = tx(W); x <= tx(E); x++) for (let y = ty(N); y <= ty(S); y++) tiles.push([x, y]);
    for (const [x, y] of tiles) {
      const t = await w.tile(src, last.id, 7, x, y);
      if (t.status !== 200) continue;
      const img = decodePngRgba(t.body!)!;
      for (let i = 0; i < img.width * img.height; i++) {
        if (img.rgba[i * 4 + 3] < 128) continue;
        total += ((((img.rgba[i * 4] - 16) / 40) << 8) | img.rgba[i * 4 + 1]) * ACC_STEP;
      }
    }
    return total;
  };
  const one = await sum('acum1hconvt');
  const three = await sum('acum3hconvt');
  assert.ok(one > 0, 'hay lluvia acumulada en 1 h');
  assert.ok(three > one, '3 h acumula más');
  // 24 h: la lista de un día, sumada en teselas de zoom 6 y ampliada.
  const r24 = await w.framesFor(['RMA14'], 'acumulado', true, 'normal', undefined, true);
  const l24 = r24.frames.at(-1)!;
  assert.ok(l24.acc?.['24'] && l24.acc['24'].n > l24.acc['3']!.n, `24 h junta más barridos (${l24.acc?.['24']?.n})`);
  const day = await sum('acum24hconvt');
  assert.ok(day >= three * 0.9, `24 h acumula al menos lo de 3 h (${day} vs ${three})`);
  // Un barrido que no está en la lista: no hay tesela.
  assert.equal((await w.tile('acum1hconvt', 1, 7, 41, 75)).status, 404);
});

test('acumulado: la suma incremental (de un final al siguiente) da lo mismo que calcularla de cero', async () => {
  const now = Date.parse('2026-12-16T22:00:00Z');
  const mk = () => new WebMet(simulatedUpstream(() => now), () => now);
  const a = mk();
  const b = mk();
  const ra = await a.framesFor(['RMA14'], 'acumulado');
  await b.framesFor(['RMA14'], 'acumulado');
  const [prev, last] = ra.frames.slice(-2);
  assert.ok(prev && last && prev.id !== last.id);
  const [W, S, E, N] = last.bbox;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * 128);
  const ty = (lat: number) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 128);
  let compared = 0;
  for (let x = tx(W); x <= tx(E); x++)
    for (let y = ty(N); y <= ty(S); y++) {
     for (const src of ['acum1hconvt', 'acum3hconvtf']) {
      await a.tile(src, prev.id, 7, x, y); // deja guardada la suma del final anterior
      const inc = await a.tile(src, last.id, 7, x, y);
      const full = await b.tile(src, last.id, 7, x, y);
      assert.equal(inc.status, full.status);
      if (inc.status !== 200) continue;
      const pa = decodePngRgba(inc.body!)!.rgba;
      const pb = decodePngRgba(full.body!)!.rgba;
      let diff = 0;
      for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) diff++;
      assert.ok(diff <= pa.length / 1000, `casi igual (${diff} bytes distintos)`);
      compared++;
     }
    }
  assert.ok(compared > 0);
});
