import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { MapasDelClima, aguaCampo, juntarFocos, leerColores, leerDibujo, leerFocos, leerTiff, mismoDia, normal, ultimaFecha } from '../providers/mapas-clima.ts';
import { encodePngIndexed } from '../png.ts';
import { NADA, REGION, REGION_LLUVIA, abre, empaca, valorEn, type MapasClima } from '../../shared/mapas-clima.ts';
import { abrir, diceFuegos, diceHielo, diceLluvia, diceMar, dicePlantas, diceSuelo, enLugar, mercator, nivelCampo, pintar, rumboA, CAPAS } from '../../src/inicio/mapas-clima-texto.ts';

const XML = `<ColorMapEntry rgb="0,0,0" transparent="true" nodata="true" ref="0"/><ColorMapEntry rgb="10,0,0" transparent="false" sourceValue="[-INF,-3.0)" value="[-INF,-3.0)" ref="1"/>
<ColorMapEntry rgb="20,0,0" sourceValue="[0.0,0.2)" value="[0.0,0.2)" ref="2"/><ColorMapEntry rgb="30,0,0" sourceValue="[3.0,+INF)" value="[3.0,+INF)" ref="3"/><ColorMapEntry rgb="40,0,0" sourceValue="[100]" value="[100]" ref="4"/>`;
const PAL = Uint8Array.from([0, 0, 0, 0, 10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 99, 99, 99, 255]);

test('GIBS: cada color a su valor, y con colores raros no se inventa', () => {
  const c = leerColores(XML);
  assert.deepEqual([...c.values()].map((v) => Math.round(v * 10) / 10), [-3.1, 0.1, 3.1, 100]);
  const v = leerDibujo(encodePngIndexed(4, 2, Uint8Array.from([1, 1, 2, 0, 1, 1, 3, 0]), PAL), c, 2)!;
  assert.deepEqual([v.ni, v.nj, Math.round(v.v[0] * 10) / 10, Math.round(v.v[1] * 10) / 10], [2, 1, -3.1, 1.6]);
  assert.equal(leerDibujo(encodePngIndexed(4, 1, Uint8Array.from([1, 4, 4, 4]), PAL), c), null);
  assert.equal(leerDibujo(encodePngIndexed(4, 1, new Uint8Array(4), PAL), c), null, 'todo transparente');
});

test('fechas: la última disponible y el mismo día del año', () => {
  assert.equal(ultimaFecha('<Domain>2026-10-01/2026-11-06/P1D,2026-11-19/2026-12-22/P1D</Domain>'), '2026-12-22');
  assert.equal(ultimaFecha('<x/>'), null);
  assert.deepEqual([mismoDia('2026-12-03', 2024), mismoDia('2026-01-01', 2019)], ['2024-12-02', '2019-01-01']);
});

test('lo normal pide cinco años, y el índice del campo junta suelo y lluvia', () => {
  const xs = [1, 2, 3, 4, 5].map((v) => Float32Array.from([v, v < 3 ? NaN : v]));
  const n = normal(xs);
  assert.equal(n.media[0], 3);
  assert.ok(Math.abs(n.desvio[0] - Math.SQRT2) < 1e-6);
  assert.ok(Number.isNaN(n.media[1]));
  const r = (v: number) => Math.round(v * 100) / 100;
  assert.equal(r(aguaCampo(0.3, 0.3, 0.05, 200, 100)), 0);
  assert.equal(r(aguaCampo(0.2, 0.3, 0.05, 50, 20)), -2);
  assert.equal(r(aguaCampo(0.31, 0.3, 0.001, 20, 200)), 0.5, 'donde casi no llueve, solo cuenta el suelo');
  assert.ok(Number.isNaN(aguaCampo(NaN, 0.3, 0.05, 200, 100)));
  assert.deepEqual([-150, -80, 0, 80, 150].map(nivelCampo), ['Muy seco', 'Seco', 'Normal', 'Húmedo', 'Muy húmedo']);
});

function tiff(f: (i: number, j: number) => number): Uint8Array {
  const W = 722, H = 360, b = Buffer.alloc(8 + W * H * 4 + H * 4 + 72 + 200), fin = 8 + W * H * 4, geo = fin + H * 4, ifd = geo + 72;
  b.writeUInt32LE(0x002a4949, 0); b.writeUInt32LE(ifd, 4);
  for (let j = 0; j < H; j++) { b.writeUInt32LE(8 + j * W * 4, fin + j * 4); for (let i = 0; i < W; i++) b.writeFloatLE(f(i, j), 8 + (j * W + i) * 4); }
  [0.5, 0.5, 0, 0, 0, 0, -0.5, 90, 0].forEach((v, k) => b.writeDoubleLE(v, geo + k * 8));
  const tags: [number, number, number, number][] = [[256, 3, 1, W], [257, 3, 1, H], [258, 3, 1, 32], [259, 3, 1, 1], [273, 4, H, fin], [278, 3, 1, 1], [33550, 12, 3, geo], [33922, 12, 6, geo + 24]];
  b.writeUInt16LE(tags.length, ifd);
  tags.forEach(([t, ty, n, v], k) => { const q = ifd + 2 + k * 12; b.writeUInt16LE(t, q); b.writeUInt16LE(ty, q + 2); b.writeUInt32LE(n, q + 4); b.writeUInt32LE(v, q + 8); });
  return new Uint8Array(b);
}
test('lluvia: el GeoTIFF se lee en el lugar justo, del otro lado de Greenwich también', () => {
  // La casilla de Buenos Aires (centro −58,75 / −34,75) es la columna 603 y la fila 249.
  const g = leerTiff(tiff((i, j) => (i === 603 && j === 249 ? 77 : -999)))!;
  assert.equal(g(-58.8, -34.8), 77);
  assert.ok(Number.isNaN(g(-58.2, -34.8)));
  assert.equal(leerTiff(new Uint8Array(200_000)), null);
});

test('fuegos: puntos y potencia de la tesela, juntados de a 10 km', () => {
  const vi = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...vi(n >> 7)]), largo = (t: number, x: number[]) => [t, ...vi(x.length), ...x], txt = (s: string) => [...Buffer.from(s)], f32 = Buffer.alloc(4);
  f32.writeFloatLE(12.5);
  const punto = (x: number, y: number) => largo(0x12, [...largo(0x12, [0, 0]), 0x18, 1, ...largo(0x22, [9, ...vi(x * 2), ...vi(y * 2)])]);
  const tesela = Uint8Array.from(largo(0x1a, [...largo(0x0a, txt('f')), ...punto(1024, 2048), ...punto(5000, 10), ...largo(0x1a, txt('FRP')), ...largo(0x22, [0x15, ...f32]), 0x28, ...vi(4096), 0x78, 2]));
  assert.deepEqual(leerFocos(tesela), [{ x: 0.25, y: 0.5, frp: 12.5 }], 'el de afuera de la tesela no se cuenta dos veces');
  assert.equal(leerFocos(new Uint8Array(gzipSync(tesela))).length, 1);
  assert.deepEqual(juntarFocos([{ lon: -60.01, lat: -30.02, frp: 3 }, { lon: -59.98, lat: -29.99, frp: 9 }, { lon: 10, lat: 10, frp: 1 }]), [[-60, -30, 2, 9]]);
});

test('grillas: ida y vuelta, valor entre casillas, y sin dato no hay valor', () => {
  const x = new Int16Array(REGION.ni * REGION.nj).fill(NADA);
  const en = (i: number, j: number) => j * REGION.ni + i;
  x[en(10, 10)] = 100; x[en(11, 10)] = 200;
  const y = abre(empaca(x)), lon = REGION.oeste + 10.5 * 0.25, lat = REGION.norte - 10.5 * 0.25;
  assert.deepEqual(y, x);
  assert.equal(valorEn(y, REGION, lon, lat), 100);
  assert.equal(valorEn(y, REGION, lon + 0.125, lat), 150);
  assert.equal(valorEn(y, REGION, lon, lat + 0.2), null);
  assert.equal(valorEn(y, REGION, 0, 0), null);
  const m = mercator(REGION, 100, 100);
  assert.ok(Math.abs(m(0, 0)[1] + 14) < 0.5 && Math.abs(m(99, 99)[1] + 58) < 0.5 && m(50, 50)[1] < -36);
  assert.deepEqual([...pintar(Int16Array.from([-150]), { oeste: 0, norte: 1, paso: 1, ni: 1, nj: 1 }, CAPAS.campo.escala!, 1, 1, () => [0.5, 0.5])], [180, 83, 26, 255]);
});

const lleno = (g: { ni: number; nj: number }, v: number) => empaca(new Int16Array(g.ni * g.nj).fill(v));
const datos = (campo: number): MapasClima => { const l = (v: number) => ({ 30: lleno(REGION_LLUVIA, v), 90: lleno(REGION_LLUVIA, v), 365: lleno(REGION_LLUVIA, v) }); return { campo: { dia: '2026-12-22', b: lleno(REGION, campo) }, suelo: { dia: '2026-12-22', anos: 10, b: lleno(REGION, 30) }, plantas: null, lluvia: { dia: '2026-12-24', mm: l(80), pct: l(75) }, mar: null, hielo: null, fuegos: { desde: '2026-12-24', hasta: '2026-12-25', x: [[-58, -34.6, 3, 5]] } }; };
test('en tu zona: lo que hay, con palabras comunes, y lo que falta no aparece', () => {
  const r = enLugar(abrir(datos(130)), -58.4, -34.6);
  assert.deepEqual(r.filas.map((f) => f[1]), ['Campo', 'Lluvia en 30 días', 'Lluvia en 90 días', 'Lluvia en un año', 'Tierra', 'Fuegos']);
  assert.equal(r.filas[1][2], '80 mm: 25 % menos que lo normal');
  assert.match(r.filas[5][2], /^3 puntos calientes a menos de 100 km\. El más cercano, a unos 35 km al este$/);
  assert.match(r.nota, /ya tiene mucha agua/);
  assert.match(enLugar(abrir(datos(-130)), -58.4, -34.6).nota, /fuego/);
  assert.equal(enLugar(abrir(datos(0)), -58.4, -34.6).nota, '');
  assert.deepEqual([diceLluvia(300, 200), diceLluvia(0, 0), diceLluvia(90, 101)], ['300 mm: 2 veces lo normal', '0 mm: casi nada', '90 mm: lo normal']);
  assert.deepEqual([diceSuelo(-30), diceSuelo(3), dicePlantas(-50), dicePlantas(150), diceMar(31), diceMar(-12)], ['30 % más seca que otros años', 'Parecida a otros años', 'Menos verdes que otros años', 'Mucho más verdes que otros años', 'Más de 3° más caliente que lo normal', '1,2° más fría que lo normal']);
  assert.equal(diceFuegos([], [-58, -34]), 'Ninguno a menos de 100 km');
  assert.deepEqual([rumboA([-58, -34], [-58, -33]), rumboA([-58, -34], [-59, -35])], ['norte', 'sudoeste']);
  assert.match(diceHielo({ dia: '', b: '', anos: [['2023', 5], ['2024', -5], ['2025', 0], ['2026', -20]] }), /20 % menos que el promedio de esta fecha en los 3 años anteriores\. Es el que menos/);
});

test('servidor: si todo falla no se cae, y lo guardado sirve al arrancar', async () => {
  const g = datos(0), hoy = Date.parse('2026-12-25T18:00:00Z');
  let escrito = '';
  const file = { persistente: true, donde: '', read: async () => JSON.stringify({ ...g, crudo: undefined }), write: async (t: string) => { escrito = t; }, readBytes: async () => null, writeBytes: async () => undefined };
  const roto = async () => { throw new Error('caída'); };
  const v = await new MapasDelClima(roto, file).response(hoy, true);
  assert.deepEqual([v!.suelo!.dia, v!.lluvia!.dia, v!.fuegos!.hasta, v!.mar], ['2026-12-22', '2026-12-24', '2026-12-25', null]);
  assert.ok(escrito && !('crudo' in v!));
  const viejo = await new MapasDelClima(roto, file).response(hoy + 30 * 86400_000, true);
  assert.deepEqual([viejo!.suelo, viejo!.lluvia, viejo!.fuegos], [null, null, null], 'lo viejo no pasa por actual');
});
