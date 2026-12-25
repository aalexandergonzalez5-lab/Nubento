import { ancla, VUELTA } from '../../src/tresd/paisaje.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { NUB, NUB_H, NUB_W, PERFIL_H, PERFIL_W, TECHO, levantar, type Mapa3D } from '../../shared/mapa3d.ts';
import { altCode, tauCode } from '../../shared/nubes.ts';
import { SAT_GRID as G, satCode } from '../../shared/satelite.ts';
import { desdeOjo, matriz, proyectar, type Vista } from '../../src/tresd/gl.ts';
import { llega, lejosDe, type Aire } from '../../src/tresd/vista.ts';
import { ARRIBA_KM, CERCA_KM, CIUDADES, ESTIRA, SUELO_KM, acercar, arrastrar, correr, elevar, enSuelo, estirar, girar, limitar, mirando, todo, viaje, volar, type Ojo } from '../../src/tresd/vuelo.ts';
import { NUBES_GRID } from '../providers/goes/abi.ts';
import { Relieve } from '../relieve.ts';

const cerca = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const LON = -58, LAT = -32, perfil = Array.from({ length: PERFIL_W * PERFIL_H }, () => [15000, 205, 8000]).flat();
/** Una tormenta en (LON, LAT) y un estrato al sudoeste. */
const ir = new Uint8Array(G.W * G.H).fill(satCode(292));
for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) if (Math.hypot(G.w + (i + 0.5) * G.step - LON, G.n - (j + 0.5) * G.step - LAT) < 0.5) ir[j * G.W + i] = satCode(205);
const alto = new Uint8Array(NUB_W * NUB_H), tau = new Uint8Array(NUB_W * NUB_H);
for (let j = 0; j < NUB_H; j++) for (let i = 0; i < NUB_W; i++) {
  const x = G.w + (i + 0.5) * NUB, y = G.n - (j + 0.5) * NUB, o = j * NUB_W + i;
  if (Math.hypot(x - LON, y - LAT) < 0.5) (alto[o] = altCode(15000)), (tau[o] = tauCode(60));
  else if (Math.hypot(x + 65, y + 40) < 1) (alto[o] = altCode(1500)), (tau[o] = tauCode(40));
}
const ns: Mapa3D['cuadros'][number]['n'] = [[LON, LAT, 20, 12]];

test('mapa 3D: la grilla de la altura medida es la que usa el servidor', () => {
  assert.deepEqual([NUBES_GRID.W, NUBES_GRID.H, NUBES_GRID.step], [NUB_W, NUB_H, NUB]);
});

test('mapa 3D: la tormenta queda en su lugar, alta y con columna; el estrato, bajo; lo demás, sin nube', () => {
  for (const [paso, med] of [[1, { alto, tau }], [1, null], [2, null]] as const) {
    const st = G.step * paso, W = G.W / paso, c = paso === 1 ? ir : Uint8Array.from({ length: W * (G.H / 2) }, (_, k) => ir[2 * Math.floor(k / W) * G.W + 2 * (k % W)]);
    const r = levantar(c, paso, perfil, ns, med), en = (lon: number, lat: number) => { const k = (Math.floor((G.n - lat) / st) * r.W + Math.floor((lon - G.w) / st)) * 4; return [(r.datos[k] * TECHO) / 255, (r.datos[k + 1] * TECHO) / 255, r.datos[k + 3]]; };
    assert.equal(r.datos.length, r.W * r.H * 4);
    const [h, p, n] = en(LON, LAT);
    cerca(h, 15, 0.4); assert.ok(p < 2 && n > 230, `${p} ${n}`);
    // Lejos del núcleo es una capa: el piso está arriba.
    assert.ok(en(LON + 0.42, LAT)[1] > 8);
    cerca(r.topes[0], 15, 0.4);
    assert.equal(en(LON + 2, LAT)[2], 0);
    if (med) { const [e, , m] = en(-65, -40); cerca(e, 1.5, 0.2); assert.ok(m > 200); assert.ok(r.nombres.some((x) => x.tipo === 'st' && Math.hypot(x.lon + 65, x.lat + 40) < 1.3)); }
  }
});

test('mapa 3D: el servidor da la lista, las imágenes enteras o a la mitad y la altura; nada de lo que no tiene', async () => {
  const T = Date.now() - 300_000, r = new Relieve({
    imagenes: () => [200, 80, 0].map((m) => ({ id: `f${m}`, t: T - m * 60_000 })), ir: () => ir, nucleos: async () => [{ lon: LON, lat: LAT, de: 1, minC: -68, perMin: 12, r: 20 }] as never, perfil: () => ({ hTrop: 15000, tTrop: 205, h20: 8000 }),
    nubes: () => ({ t: T, alto, tau }), rayos: (a) => [{ lon: LON, lat: LAT, t: a }, { lon: 0, lat: 0, t: a }],
  });
  const m = JSON.parse((await r.mapa())!.toString()) as Mapa3D;
  assert.deepEqual([m.cuadros.map((c) => c.id), m.nubes, m.perfil.length], [['f80', 'f0'], T, PERFIL_W * PERFIL_H * 3]);
  assert.ok(m.rayos.length > 90 && m.rayos.every((v, k) => k % 3 === 2 || v === [LON, LAT][k % 3] * 100));
  assert.deepEqual(gunzipSync((await r.imagen('f0', 1))!).length, G.W * G.H);
  assert.deepEqual(gunzipSync((await r.imagen('f80', 2))!).length, (G.W * G.H) / 4);
  assert.equal(await r.imagen('f200', 1), null);
  assert.equal(gunzipSync((await r.medidas(T))!).length, NUB_W * NUB_H * 2);
  assert.equal(await r.medidas(T - 1), null);
});

const ojo = (o: Partial<Ojo> = {}): Ojo => ({ lon: -60, lat: -35, z: 300, az: 0, alt: -40, ...o });
test('volar: acercándose se llega al suelo mirando al cielo, y alejándose se vuelve arriba mirando abajo', () => {
  const o = ojo();
  for (let k = 0; k < 60; k++) acercar(o, 0.8);
  assert.ok(enSuelo(o.z) && o.z >= SUELO_KM && o.alt > 0, JSON.stringify(o));
  // Se llega a lo que estaba en el centro de la pantalla, no a cualquier lado.
  assert.ok(o.lat > -34 && o.lat < -29, String(o.lat));
  for (let k = 0; k < 90; k++) acercar(o, 1.25);
  assert.ok(o.z === ARRIBA_KM && o.alt < -20);
  const p = ojo({ z: 5 });
  for (let k = 0; k < 40; k++) elevar(p, 0.8);
  assert.deepEqual([p.z, p.lon, p.lat], [SUELO_KM, -60, -35]);
});

test('volar: el mapa sigue al dedo, y no se sale de la zona', () => {
  const o = ojo({ alt: -89 });
  arrastrar(o, 100, 0, 800);
  assert.ok(o.lon < -60); cerca(o.lat, -35, 0.05);
  const p = ojo({ az: 90 });
  correr(p, 111.32, 0);
  cerca(p.lat, -35, 1e-6); cerca(p.lon, -60 + 1 / Math.cos((35 * Math.PI) / 180), 1e-3);
  assert.ok(limitar(ojo({ lon: 0, lat: 40 })).lon < -40);
});

test('volar: el viaje sale y llega justo, y lo elegido queda en el centro', () => {
  const a = todo(0.5), b = mirando(-58, -32, 30, 120, 60);
  for (const [k, q] of [[0, a], [1, b]] as const) { const v = viaje(a, b, k); cerca(v.lon, q.lon, 1e-6); cerca(v.lat, q.lat, 1e-6); cerca(v.z, q.z, 1e-6); }
  const v: Vista = { ojo: [b.lon, b.lat, b.z], az: b.az, alt: b.alt, fov: 50, ex: 2 }, M = matriz(v, 0.5), c = proyectar(M, v, [...desdeOjo(v.ojo, -58, -32), 0])!;
  cerca(c[0], 0.5, 0.01); cerca(c[1], 0.5, 0.02);
  // Lo que queda atrás del horizonte no se nombra.
  const s: Vista = { ojo: [-60, -35, SUELO_KM], az: 0, alt: 0, fov: 60, ex: 1 };
  assert.equal(proyectar(matriz(s, 1), s, [0, 200, 0]), null);
  assert.ok(proyectar(matriz(s, 1), s, [0, 200, 12]));
});

test('volar: las ciudades están en la zona y sin repetir', () => {
  assert.equal(new Set(CIUDADES.map((c) => c[0])).size, CIUDADES.length);
  for (const [n, lon, lat] of CIUDADES) assert.ok(lon > G.w && lon < G.e && lat > G.s && lat < G.n, n);
});

test('mapa 3D: una torre que asoma del yunque se dibuja más alta, y el cartel dice lo medido', () => {
  const m = Uint8Array.from(ir);
  for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) { const d = Math.hypot(G.w + (i + 0.5) * G.step - LON, G.n - (j + 0.5) * G.step - LAT); if (d < 2) m[j * G.W + i] = satCode(d < 0.12 ? 205 : 222); }
  const r = levantar(m, 1, perfil, ns, null), en = (lon: number) => { const k = (Math.floor((G.n - LAT) / G.step) * r.W + Math.floor((lon - G.w) / G.step)) * 4; return (r.datos[k] * TECHO) / 255; };
  // Lejos de la torre el yunque es parejo: queda como estaba.
  const yunque = en(LON + 1.2), medida = r.topes[0] - yunque;
  assert.ok(medida > 0.5, String(medida));
  assert.ok(en(LON) - yunque > medida * 1.5, `${en(LON)} ${yunque} ${medida}`);
  assert.ok(en(LON) < TECHO);
});

test('volar: la altura va a escala real en el suelo y se estira en el aire', () => {
  assert.equal(estirar(SUELO_KM), 1);
  assert.equal(estirar(74), ESTIRA);
});

test('volar: la mirada gira libre y nadie la acomoda, y la palanca va para donde se mira', () => {
  const o = ojo({ z: 80, alt: -20 });
  girar(o, 0, 800, 800);
  // Sensible, pero sin volverse loca: menos de 100 grados con toda la pantalla.
  assert.ok(o.alt > 40 && o.alt < 80);
  const a = o.alt;
  acercar(o, 0.5, true); elevar(o, 0.5, true);
  assert.equal(o.alt, a);
  const z = o.z;
  volar(o, 10, 0);
  assert.ok(o.z > z + 8);
  // Mirando para abajo se baja, sin pasar del suelo.
  o.alt = -89; volar(o, 9999, 0);
  assert.equal(o.z, SUELO_KM);
  assert.ok(CERCA_KM > 330);
});

test('desde el suelo: tapan la Tierra, las nubes del medio y la bruma; desde el aire no', () => {
  const v = (z: number, ex = 1): Vista => ({ ojo: [-58.4, -34.6, z], az: 0, alt: 5, fov: 50, ex }), claro: Aire = () => null, nublado: Aire = () => ({ techo: 9, piso: 1.5, w: 1, mm: 0 }), llueve: Aire = () => ({ techo: 9, piso: 3, w: 0.1, mm: 40 });
  // Una tormenta de Corrientes (~790 km) no se ve desde Buenos Aires; una a 60 km, sí.
  assert.equal(llega(v(SUELO_KM), claro, -58.8, -27.5, 17), 0);
  const cerca = llega(v(SUELO_KM), claro, -58.4, -34.06, 12);
  assert.ok(cerca > 0.6, String(cerca));
  assert.ok(llega(v(SUELO_KM), claro, -58.4, -32.8, 12) < cerca);
  assert.ok(llega(v(SUELO_KM), nublado, -58.4, -34.06, 12) < 0.01);
  assert.ok(llega(v(SUELO_KM), llueve, -58.4, -34.06, 2) < cerca * 0.9);
  // Un rayo bajo, atrás del horizonte: antes se dibujaba encima del suelo.
  assert.equal(llega(v(SUELO_KM), claro, -58.4, -32.3, 3), 0);
  assert.equal(llega(v(74, ESTIRA), nublado, -58.4, -34.06, 12), 1);
  assert.ok(lejosDe(SUELO_KM) < 310 && lejosDe(74) > 5000 && lejosDe(ARRIBA_KM) === 12_000);
});

test('suelo de cerca: las casas quedan quietas al volar', () => {
  // El mismo punto del mapa, visto desde dos lugares a 1 km, tiene que caer en el mismo casillero.
  const de = (lon: number, lat: number, q: [number, number]) => { const [x, y, e] = ancla(lon, lat), kx = (q[0] - lon) * 111.32 * Math.cos((lat * Math.PI) / 180), ky = (q[1] - lat) * 111.32; return [x + kx * e, y + ky]; };
  const q: [number, number] = [-58.45, -34.6], a = de(-58.455, -34.605, q), b = de(-58.445, -34.596, q);
  for (const k of [0, 1]) { const d = Math.abs(a[k] - b[k]) % VUELTA; assert.ok(Math.min(d, VUELTA - d) < 1e-6, `${a} ${b}`); }
});
