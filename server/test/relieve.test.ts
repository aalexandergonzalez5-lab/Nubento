import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { aCamara, armarCielo, declinacion, ejesCelu, enDireccion, relieveMedido, vecinas } from '../../shared/cielo-nubes.ts';
import { altCode, tauCode, tauDe, tipoNube } from '../../shared/nubes.ts';
import { alto, altoVisto, enderezar, masAlto, punos, relieve } from '../../shared/relieve.ts';
import { SAT_GRID, satCode } from '../../shared/satelite.ts';
import { matriz, proyectar, type Vista } from '../../src/tresd/gl.ts';
import { NUBES_GRID } from '../providers/goes/abi.ts';
import { paralaje } from '../providers/lluvia/calculo.ts';
import { Relieve } from '../relieve.ts';

const cerca = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const T = Date.now() - 5 * 60_000, perfil = { hTrop: 15000, tTrop: 205, h20: 8000 };
/** Una tormenta a 100 km al este (−34, −60) y un estrato bajo al oeste. */
const lonT = -60 + 100 / (111.32 * Math.cos((34 * Math.PI) / 180));
const ir = (() => { const g = SAT_GRID, a = new Uint8Array(g.W * g.H).fill(satCode(290)); for (let j = 0; j < g.H; j++) for (let i = 0; i < g.W; i++) if (Math.hypot(g.w + (i + 0.5) * g.step - lonT, g.n - (j + 0.5) * g.step + 34) < 0.3) a[j * g.W + i] = satCode(205); return a; })();
const campo = (() => {
  const g = NUBES_GRID, alto = new Uint8Array(g.W * g.H), tau = new Uint8Array(g.W * g.H);
  for (let j = 0; j < g.H; j++) for (let i = 0; i < g.W; i++) { const x = g.w + (i + 0.5) * g.step, y = g.n - (j + 0.5) * g.step, o = j * g.W + i; if (Math.hypot(x - lonT, y + 34) < 0.35) { alto[o] = altCode(14_000); tau[o] = tauCode(60); } else if (x < -60.1 && x > -61.2 && Math.abs(y + 34) < 0.6) { alto[o] = altCode(1500); tau[o] = tauCode(30); } }
  return { t: T, alto, tau };
})();
/** Los núcleos llegan como se ven, corridos. */
const PAR = paralaje(-60, -34);
const hacer = (nubes: typeof campo | null = campo) => new Relieve({
  imagenes: () => [80, 40, 0].map((m) => ({ id: `f${m}`, t: T - m * 60_000 })), ir: () => ir, nucleos: async () => [{ lon: lonT + PAR[0] * 12, lat: -34 + PAR[1] * 12, de: 1, minC: -68, perMin: 12, r: 15 }] as never, perfil: () => perfil, nubes: () => nubes,
  rayos: (a) => [{ lon: lonT, lat: -34, t: a }, { lon: -50, lat: -20, t: a }],
});
const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

test('relieve: el recorte trae imágenes, núcleos y solo los rayos de la zona, con el centro redondeado', async () => {
  const r = (await hacer().de(-60.04, -33.93, 200))!;
  assert.deepEqual([r.lon, r.lat, r.cuadros.length], [-60, -34, 3]);
  for (const c of r.cuadros) assert.equal(bytes(c.ir).length, r.W * r.H);
  assert.ok(r.rayos.length % 3 === 0 && r.rayos.length > 200);
  for (let i = 0; i < r.rayos.length; i += 3) cerca(r.rayos[i], (lonT + 60) * 100, 1);
  const { datos, max } = relieve(bytes(r.cuadros[2].ir), r, r.cuadros[2].n);
  cerca(masAlto(max, r, 100, 0, 25), 15, 0.3);
  assert.equal(masAlto(max, r, -100, 0, 25), 0);
  assert.ok(datos.every(Number.isFinite));
  // La nube de prueba se ve en lonT: su lugar verdadero está corrido lo que marca el satélite para 15 km de alto.
  const d = enderezar(datos, r);
  let sx = 0, sy = 0, w = 0;
  for (let j = 0; j < r.H; j++) for (let i = 0; i < r.W; i++) { const k = (j * r.W + i) * 4; if (d[k] > 12 && d[k + 3] > 0.5) { sx += r.w + i * r.step; sy += r.nn - j * r.step; w++; } }
  const [ax, ay] = [sx / w, sy / w], [bx, by] = [lonT - r.par[0] * 15, -34 - r.par[1] * 15];
  cerca(ax, bx, 0.03); cerca(ay, by, 0.03);
});

test('alto: más frío, más alto, y sin saltos', () => {
  for (let k = 200, a = 99; k < 290; k++) { const h = alto(k, perfil); assert.ok(h <= a + 1e-6 && a - h < 99); if (k > 200) assert.ok(a - h < 0.6, `${k}`); a = h; }
});

test('tipos: los nueve del ISCCP, y los rayos mandan', () => {
  const f = Infinity;
  assert.deepEqual([[10, 1], [10, 10], [10, 40], [5, 1], [5, 10], [5, 40], [1.5, 1], [1.5, 10], [1.5, 40]].map(([h, t]) => tipoNube(h, t, f)), ['ci', 'cs', 'ns', 'ac', 'as', 'ns', 'cu', 'sc', 'st']);
  assert.equal(tipoNube(13, 40, 0.5), 'cb');
  assert.equal(tipoNube(12, 8, 2), 'yu');
  for (const t of [0.1, 1, 3.6, 23, 100]) cerca(tauDe(tauCode(t)) / t, 1, 0.12);
});

test('cielo: nombra la tormenta al este y el estrato al oeste, y sabe a qué se apunta', async () => {
  const r = (await hacer().de(-60, -34, 300, true))!, nb = r.nubes!, a = bytes(nb.alto), t = bytes(nb.tau), n = r.cuadros[0].n, c = armarCielo(r, n, a, t), vs = vecinas(c, n);
  assert.equal(r.cuadros.length, 1);
  const cb = vs.find((v) => v.tipo === 'cb')!;
  cerca(cb.az, 90, 1); cerca(cb.d, 100, 2); cerca(cb.techo, 14, 0.2); assert.equal(cb.tapada, false);
  const st = vs.find((v) => v.tipo === 'st')!;
  assert.ok(st.az > 200 && st.az < 340);
  const q = enDireccion(c, 90, 5)[0];
  assert.equal(q.tipo, 'cb'); assert.ok(q.d > 60 && q.d < 100);
  assert.equal(enDireccion(c, 0, 20).length, 0);
  assert.equal(enDireccion(c, 270, 8)[0].tipo, 'st');
  assert.ok(relieveMedido(bytes(r.cuadros[0].ir), r, n, a, t).every(Number.isFinite));
  assert.equal((await hacer(null).de(-60, -34, 300, true))!.nubes, null);
});

test('una nube atrás de otra gruesa queda marcada como tapada', async () => {
  const g = NUBES_GRID, alto2 = campo.alto.slice(), tau2 = campo.tau.slice();
  for (let j = 0; j < g.H; j++) for (let i = 0; i < g.W; i++) { const x = g.w + (i + 0.5) * g.step, o = j * g.W + i; if (x > -60.1 && x < -59.6 && Math.abs(g.n - (j + 0.5) * g.step + 34) < 0.5) { alto2[o] = altCode(2500); tau2[o] = tauCode(40); } }
  const r = (await hacer({ t: T, alto: alto2, tau: tau2 }).de(-60, -34, 300, true))!, n = r.cuadros[0].n;
  assert.equal(vecinas(armarCielo(r, n, bytes(r.nubes!.alto), bytes(r.nubes!.tau)), n).find((v) => v.tipo === 'cb')!.tapada, true);
});

test('altura en el cielo, brújula y celular', () => {
  cerca(altoVisto(14, 100), 7.6, 0.2);
  assert.ok(altoVisto(10, 450) < 0);
  assert.equal(punos(10), 'a un puño del horizonte');
  cerca(declinacion(-58.4, -34.6), -10.1, 0.5); cerca(declinacion(-70, -50), 10, 0.1);
  // Parado y derecho: con alfa 0 la cámara de atrás mira al norte; al girar a la izquierda (alfa crece), al oeste.
  let e = aCamara(...(Object.values(ejesCelu(0, 90, 0)) as [never, never]));
  cerca((e.az + 180) % 360, 180, 0.01); cerca(e.alt, 0, 0.01); cerca(e.giro, 0, 0.01);
  e = aCamara(...(Object.values(ejesCelu(90, 120, 0)) as [never, never]));
  cerca(e.az, 270, 0.01); cerca(e.alt, 30, 0.01);
  // Acostado con la pantalla girada: sigue derecho.
  e = aCamara(...(Object.values(ejesCelu(0, 0, -90, 90)) as [never, never]));
  cerca(e.alt, 0, 0.01); cerca(Math.abs(e.giro), 0, 0.01);
});

test('cámara: lo que está adelante cae en el centro, y a la derecha lo de la derecha', () => {
  const v: Vista = { ojo: [0, 0, 0.01], az: 90, alt: 0, fov: 60, ex: 1, curva: 0 }, M = matriz(v, 1);
  const c = proyectar(M, v, [50, 0, 0.01])!, d = proyectar(M, v, [50, -10, 5])!;
  cerca(c[0], 0.5, 1e-6); cerca(c[1], 0.5, 1e-3); assert.ok(d[0] > 0.5 && d[1] < 0.5);
  assert.equal(proyectar(M, v, [-50, 0, 0]), null);
});
