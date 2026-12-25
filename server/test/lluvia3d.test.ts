import { existsSync } from 'node:fs';
import { FONDOS, fondoDe } from '../../src/tresd/fondos.ts';
import { clase, cuadro } from '../../src/tresd/zona.ts';
import { horaViva, RATO } from '../../src/tresd/destellos.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { rrCode } from '../../shared/lluvia.ts';
import { BLANCO, LL_H, LL_W } from '../../shared/mapa3d.ts';
import { SAT_GRID as G, satCode } from '../../shared/satelite.ts';
import { TIPOS } from '../../shared/tipo-precip.ts';
import { copos } from '../../src/tresd/copos.ts';
import { Destellos, MAX_LUCES } from '../../src/tresd/destellos.ts';
import { arbol, canal, mega } from '../../src/tresd/rayos.ts';
import { GlmFeed } from '../providers/glm/index.ts';
import { Relieve } from '../relieve.ts';

const LON = -58, LAT = -32, T = Date.now() - 300_000, celda = (lon: number, lat: number) => Math.floor((G.n - lat) / G.step) * G.W + Math.floor((lon - G.w) / G.step);
const g = new Uint8Array(G.W * G.H).fill(1), tipo = new Uint8Array(G.W * G.H), k0 = celda(LON, LAT);
g[k0] = rrCode(40);
g[celda(-70, -50)] = rrCode(2);
tipo[celda(-70, -50)] = TIPOS.indexOf('nieve');
const nuevo = (lluvia: boolean) => new Relieve({
  imagenes: () => [{ id: 'f0', t: T }], ir: () => new Uint8Array(G.W * G.H).fill(satCode(250)), nucleos: async () => [], perfil: () => ({ hTrop: 15000, tTrop: 205, h20: 8000 }), nubes: () => null, rayos: () => [],
  lluvia: (t) => (lluvia && t === T ? { g, tipo } : null), formas: (a, b) => [{ t: (a + b) / 2, lon: LON, lat: LAT, p: [LON, LAT, LON + 0.1, LAT] }],
});

test('lluvia 3D: a la mitad del detalle no se pierde un chaparrón chico, y la nieve va aparte', async () => {
  const b = gunzipSync((await nuevo(true).lluvia('f0'))!), n = LL_W * LL_H, en = (lon: number, lat: number) => Math.floor((G.n - lat) / G.step / 2) * LL_W + Math.floor((lon - G.w) / G.step / 2);
  assert.equal(b.length, n * 2);
  assert.equal(b[en(LON, LAT)], rrCode(40));
  assert.equal(b[n + en(LON, LAT)], 0);
  assert.deepEqual([b[en(-70, -50)], b[n + en(-70, -50)]], [rrCode(2), 255]);
  assert.equal(BLANCO.length, TIPOS.length);
});

test('lluvia 3D: sin lluvia calculada para esa imagen, no se inventa', async () => {
  assert.equal(await nuevo(false).lluvia('f0'), null);
  assert.equal(await nuevo(true).lluvia('otra'), null);
});

test('rayos 3D: solo los de una imagen que existe, con su recorrido', () => {
  const r = nuevo(true).rayos3d(T)!;
  assert.deepEqual([r.desde, r.hasta], [T - 300_000, T]);
  assert.deepEqual(r.rayos, [[1500, -5800, -3200, -5790, -3200]]);
  assert.equal(nuevo(true).rayos3d(T + 1), null);
});

test('rayos 3D: del GLM salen los lugares de cada rayo, sin repetir los pegados ni mezclar rayos', async () => {
  const t0 = Date.UTC(2026, 11, 25, 4), groups = { t: Float64Array.from([t0, t0 + 2, t0 + 4, t0 + 6]), lat: Float32Array.from([-32, -32, -32, -35]), lon: Float32Array.from([-58, -57.99, -57.9, -60]), fid: Uint16Array.from([1, 1, 1, 2]) };
  const f = new GlmFeed({ text: async () => '<Key>GLM-L2-LCFA/2026/359/04/OR_GLM-L2-LCFA_G19_s20263590400000_e20263590400200_c20263590400210.nc</Key>', bytes: async () => new Uint8Array() }, async () => Object.assign([], { groups }));
  await f.refresh(t0 + 60_000);
  const xs = f.formas(t0 - 1000, t0 + 60_000);
  assert.deepEqual(xs.map((x) => x.p.length), [4, 2]);
  assert.ok(Math.abs(xs[0].p[2] + 57.9) < 1e-4);
  assert.equal(f.formas(t0 + 1000, t0 + 60_000).length, 0);
});

test('rayos 3D: el dibujo pasa por donde se vio la luz, une todo y ninguno toca el suelo', () => {
  const p: [number, number][] = [[0, 0], [30, 0], [10, 2], [20, 1]];
  assert.deepEqual(arbol(p), [[0, 2], [2, 3], [3, 1]]);
  const c = canal(p, 7, 12, 5);
  for (const [x, y] of p) assert.ok(c.some(({ a, b }) => [a, b].some((q) => Math.hypot(q[0] - x, q[1] - y) < 1e-6)));
  for (let s = 0; s < 40; s++) for (const { a, b, k } of [...canal([[0, 0]], 7, 12, s), ...canal(p, 6, 9, s)]) assert.ok(Math.min(a[2], b[2]) > 1 && Math.max(a[2], b[2]) < 13 && k >= 0 && k <= 1);
  // El mismo rayo se dibuja siempre igual.
  assert.deepEqual(canal(p, 7, 12, 5), c);
});

test('copos: el ruido de las nubes ocupa todo el rango y se repite sin costura', () => {
  const N = 16, c = copos(N), en = (x: number, y: number, z: number) => c[((z % N) * N + (y % N)) * N + (x % N)];
  let costura = 0, adentro = 0;
  for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) (costura += Math.abs(en(N - 1, y, z) - en(N, y, z))), (adentro += Math.abs(en(7, y, z) - en(8, y, z)));
  assert.ok(costura < adentro * 1.6, `${costura} ${adentro}`);
  assert.ok(Math.min(...c) < 10 && Math.max(...c) > 245);
});

const MEGA = { t: '2026-12-25T05:00:00.000Z', s: 2, km: 150, lon: -59.2, lat: -32, a: [-60, -32] as [number, number], b: [-58.4, -32] as [number, number], parts: 3, pts: [[-60, -32, 0], [-59.85, -32, 0.5], [-58.55, -32, 1.5], [-58.4, -32, 2]] as [number, number, number][], edges: [[0, 1], [2, 1], [2, 3]] as [number, number][] };
const lugar = () => ({ h: 7, tope: 14 }), vista = { ojo: [-59.2, -33.5, 60] as [number, number, number], az: 0, alt: -15, fov: 50, ex: 3 };

test('megarrayo en 3D: va de donde empezó a donde terminó, dentro de la nube, y no toca el suelo', () => {
  const ts = mega(MEGA, lugar);
  assert.ok(ts.length > 20 && ts.every((t) => t.a[2] >= 1.2 && t.b[2] >= 1.2 && t.a[2] <= 14 && t.b[2] <= 14 && t.tono >= 1 && t.tono <= 2));
  // Lo que se prende primero está al oeste y lo último al este.
  const oeste = Math.min(...ts.map((t) => t.k)), este = Math.max(...ts.map((t) => t.k));
  assert.ok(ts.find((t) => t.k === oeste)!.a[0] < -60 && ts.find((t) => t.k === este)!.a[0] > 40);
  // El tramo donde el satélite no vio luz (más de 20 km) va fino.
  assert.ok(ts.some((t) => t.g < 0.4 && Math.abs(t.a[0]) < 60) && ts.some((t) => t.g > 2));
  assert.deepEqual(mega(MEGA, lugar), ts);
});

test('destellos: en la animación cada megarrayo sale a su hora, avanza y se apaga', () => {
  const d = new Destellos(lugar), ms = [{ t: 100, f: MEGA }], nada = () => [];
  d.avanzar(0, 0, vista, nada, ms); d.avanzar(1, 90, vista, nada, ms);
  assert.equal(d.carteles(1).length, 0);
  d.avanzar(2, 110, vista, nada, ms);
  const a = d.trazos(2.2, vista.ojo).length, b = d.trazos(3.2, vista.ojo).length;
  assert.ok(a > 0 && b > a && a % 9 === 0);
  assert.match(d.carteles(2.2)[0].t, /^Megarrayo de 150 km · /);
  assert.ok(d.luz(2.5, vista.ojo).length);
  d.avanzar(9, 120, vista, nada, ms);
  assert.equal(d.trazos(9, vista.ojo).length, 0);
  assert.equal(d.luz(9, vista.ojo).length, 0);
});

test('destellos: muchos rayos prenden la nube por zonas, sin pasarse, y no más de dos veces por segundo', () => {
  const xs = Array.from({ length: 900 }, (_, k): [number, number, number] => [-61 + (k % 30) * 0.12, -33 + Math.floor(k / 30) * 0.12, k]);
  const d = new Destellos(lugar);
  let veces = 0;
  const entre = () => (veces++, xs);
  for (let s = 0; s <= 2; s += 0.05) { d.avanzar(s, s * 100, vista, entre, []); const l = d.luz(s, vista.ojo); assert.ok(l.length <= MAX_LUCES * 4 && l.every((x, k) => k % 4 !== 3 || (x > 0 && x <= 1.3))); }
  assert.ok(veces >= 3 && veces <= 4, String(veces));
  // Quieto en una hora: prendida pareja, sin rayos dibujados.
  d.fijos(xs, vista);
  assert.ok(d.luz(50, vista.ojo).length > 0 && !d.trazos(50, vista.ojo).length);
});

test('destellos: lo que tapa la Tierra o una nube no se dibuja', () => {
  const d = new Destellos(lugar);
  d.avanzar(0, 0, vista, () => [], []); d.avanzar(1, 100, vista, () => [], [{ t: 50, f: MEGA }]);
  const todo = d.trazos(3, vista.ojo).length, medio = d.trazos(3, vista.ojo, (lon) => (lon < -59.2 ? 1 : 0)).length;
  assert.ok(medio > 0 && medio < todo);
  assert.equal(d.trazos(3, vista.ojo, () => 0).length, 0);
  assert.equal(d.luz(2, vista.ojo, () => 0).length, 0);
});

test('en vivo salen los rayos que hubo, ni uno más', () => {
  // Una tormenta de 2 por minuto: en un minuto de pantalla se ven 2.
  const fin = 9000, rayos = Array.from({ length: 10 }, (_, k) => fin - RATO + 15 + k * 30), v = { ojo: [-60, -34, 0.02] as [number, number, number], az: 0, alt: 10, fov: 60, ex: 1 }, d = new Destellos(() => ({ h: 6, tope: 12 }));
  let n = 0;
  for (let s = 0; s < 60; s += 0.1) d.avanzar(s, horaViva(fin, s), v, (a, b) => { const x = rayos.filter((t) => t > a && t <= b).map((t): [number, number, number] => [-60, -33.7, t]); n += x.length; return x; }, []);
  assert.equal(n, 2);
});

test('cada zona arranca con un paisaje parecido, y están las fotos', () => {
  for (const [lon, lat, f] of [[-58.4, -34.6, 'campo'], [-60.7, -31.6, 'campo'], [-64.5, -31.4, 'sierra'], [-66.85, -29.4, 'seco'], [-68.8, -32.9, 'seco'], [-65.3, -23.6, 'seco'], [-67.5, -45.8, 'seco'], [-57.6, -25.3, 'campo'], [-70.65, -33.45, 'campo'], [-51.2, -30, 'campo']] as const) assert.equal(fondoDe(lon, lat), f, `${lon},${lat}`);
  for (const f of Object.keys(FONDOS)) for (const m of ['', '-m', '-mini']) assert.ok(existsSync(new URL(`../../src/tresd/fondos/${f}${m}.webp`, import.meta.url)));
});

test('el paisaje del suelo sale del lugar: ciudad, barrio, playa o el de la región', () => {
  const r = { altos: 0, lugares: 0, calles: 3, urbano: false, mar: false };
  assert.equal(clase({ ...r, altos: 69, lugares: 6763, calles: 300, urbano: true }, -58.38, -34.6), 'ciudad');
  assert.equal(clase({ ...r, altos: 5, lugares: 2827, calles: 229, urbano: true }, -68.84, -32.89), 'ciudad');
  assert.equal(clase({ ...r, altos: 3, lugares: 1165, calles: 355, urbano: true }, -58.62, -34.65), 'barrio');
  assert.equal(clase({ ...r, urbano: true }, -60.5, -37.8), 'barrio');
  assert.equal(clase({ ...r, mar: true }, -57.05, -37.5), 'playa');
  assert.equal(clase(r, -61.1, -34.5), 'campo');
  assert.equal(clase(r, -67.85, -29.8), 'seco');
  const c = cuadro(-58.62, -34.651);
  assert.deepEqual([c.x, c.y], [5524, 9874]);
});
