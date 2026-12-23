import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEZCLADA, potencialDe, severa, type Aire } from '../../shared/potencial.ts';
import { enParte, partesDe, partesVivas, peligrosDia, peligrosEn, quedan } from '../../shared/riesgo.ts';
import { AYUDAS } from '../../shared/potencial.ts';
import { Potenciales, potencialEn, type FuentePot } from '../potencial.ts';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RiesgoHistoria } from '../riesgo-historia.ts';
import { nucleoCerca, type Nucleo } from '../nucleos.ts';
import { acertadas, leer, resumenZonas, nivelEn, N as NR, casilla, type Datos } from '../../src/inicio/riesgo-cuentas.ts';
import { CAPAS } from '../../shared/riesgo.ts';
import { diaSevero, tiraHtml } from '../../src/inicio/severo.ts';
import type { ModelDay, ModelsPointResponse } from '../../shared/modelos.ts';
import { latDe, lonDe, N, NI } from '../../shared/grilla.ts';

const aire = (o: Partial<Aire> = {}): Aire => ({ cape: 3000, corte: 25, rocio: 22, norte: 5, dT: 25, giro: 0, frente: 100, rota: 200, ...o });

test('potencial: pide energía, viento y algo que dispare; lo que falta medir no baja', () => {
  const c = (o: Partial<Aire>) => potencialDe(aire(o))?.c;
  assert.deepEqual([c({}), c({ cape: 50 }), c({ corte: 5 }), c({ corte: 12 })], [3, 0, 0, 2]);
  // Los números del estudio: con 20 m/s alcanza con unos 120 J/kg; con 10 m/s hacen falta más de 1700.
  assert.deepEqual([severa(120, 20) >= 1, severa(110, 20) >= 1, severa(1800, 10) >= 1, severa(1700, 10) >= 1, severa(90, 40)], [true, false, true, false, 0]);
  // Primavera: poca energía y mucho viento ya es «medio», nunca «alto»; mucha energía sin viento, no llega.
  assert.deepEqual([c({ cape: 400, corte: 28 }), c({ cape: 5000, corte: 9 })], [2, 1]);
  assert.equal(c({ rocio: 8 }), 0, 'con el suelo seco la energía está más arriba');
  assert.equal(c({ rocio: NaN }), 3);
  assert.ok(severa(3000 * MEZCLADA, 25) > 1);
  assert.equal(c({ frente: Infinity }), 2);
  assert.equal(c({ frente: Infinity, rota: 0, cape: 1000 }), 1);
  assert.equal(c({ rota: 0 }), 2);
  assert.equal(c({ rota: NaN }), 3);
  assert.equal(c({ frente: Infinity, rota: 0, cape: 3500 }), 3, 'extremo: alcanza solo');
  assert.equal(c({ frente: NaN }), 3);
  assert.equal(potencialDe(aire({ cape: NaN })), null);
  assert.deepEqual(potencialDe(aire())!.a, ['frente', 'rota']);
  assert.ok(AYUDAS.length <= 8);
});

test('peligro por horas: sin tormenta no hay nada; el potencial sube hasta media y baja un escalón', () => {
  assert.deepEqual([enParte('granizo', 3, 0, 3), enParte('granizo', 3, 3, null), enParte('granizo', 3, 3, 0), enParte('granizo', 1, 3, 3), enParte('granizo', 2, 3, 3), enParte('granizo', 1, 2, 3), enParte('granizo', 0, 2, 3), enParte('granizo', 0, 3, 3)], [0, 3, 2, 2, 2, 2, 0, 1]);
  // Las ráfagas solo dejan de ser «muy baja»; la lluvia y el tornado no cambian.
  assert.deepEqual([enParte('rafagas', 0, 1, 3), enParte('rafagas', 0, 0, 3), enParte('rafagas', 0, 3, 2), enParte('rafagas', 1, 3, 3)], [1, 0, 0, 1]);
  assert.deepEqual([enParte('rafagas', 3, 3, 0), enParte('lluvia', 1, 3, 3), enParte('tornado', 1, 3, 3)], [3, 1, 1]);
});

test('las tormentas de ahora cuentan en su parte del día y, cerca del cambio, en la que sigue', () => {
  const de = (h: string, f = '2026-12-23') => partesVivas(Date.parse(h), f);
  assert.deepEqual([de('2026-12-23T19:00:00Z'), de('2026-12-23T20:30:00Z'), de('2026-12-23T21:10:00Z')], [[2], [2, 3], [3]]);
  // Pasada la medianoche argentina, las de recién son de la madrugada.
  assert.deepEqual([de('2026-12-24T02:50:00Z', '2026-12-24'), de('2026-12-24T02:50:00Z')], [[0], [3]]);
  assert.deepEqual([quedan(true, Date.parse('2026-12-23T19:00:00Z')), quedan(false, Date.parse('2026-12-23T19:00:00Z'))], [[2, 3], [0, 1, 2, 3]]);
});

test('de toda la región: una casilla dice lo mismo que la cuenta, y sin carta no se sabe', async () => {
  const val: Record<string, number> = { cape: 3000, u10: 0, v10: 0, u500: 25, v500: 0, u925: 0, v925: -10, u850: 5, v850: -15, u700: 15, v700: -8, u250: 40, v250: 0, t850: 20, t500: -12, rocio: 22, giro: 0 };
  const t0 = Date.parse('2026-12-23T15:00:00Z');
  const f: FuentePot = {
    corrida: 1, frentes: () => [{ k: 'frio', p: [[-66, -33], [-62, -33]] }],
    mapas: { valores: async (t) => (t === t0 ? Object.fromEntries(Object.entries(val).map(([k, v]) => [k, Float32Array.from({ length: N }, (_, i) => (k === 'cape' && lonDe(i % NI) > -60 ? NaN : latDe(Math.floor(i / NI)) < -40 && k === 'cape' ? 0 : v))])) : null) },
  };
  const d = await new Potenciales(() => f).dia('2026-12-23');
  assert.deepEqual(d.map(Boolean), [false, false, true, false]);
  assert.deepEqual(potencialEn(d[2], -64, -33.1), { c: 3, r: 4, e: 3, v: 3, a: ['frente', 'norte', 'frio', 'rota'] });
  assert.deepEqual(potencialEn(d[2], -64, -25)!.a, ['norte', 'frio', 'rota']);
  assert.equal(potencialEn(d[2], -64, -45)!.c, 0);
  assert.deepEqual([potencialEn(d[2], -58, -34), potencialEn(d[0], -64, -33), potencialEn(d[2], 20, 20)], [null, null, null]);
  assert.deepEqual(await new Potenciales(() => null).dia('2026-12-23'), [null, null, null, null]);
});

test('la tormenta más cercana: gana la que llega y dice si no viene ninguna', () => {
  const n = (lon: number, heading: number) => ({ lon, lat: -31, r: 10, clase: 1, motion: { kmh: 60, heading } }) as unknown as Nucleo;
  assert.equal(nucleoCerca([n(-60.9, 270), n(-61.4, 90)], -60, -31)!.eta! > 0, true);
  const no = nucleoCerca([n(-61, 270)], -60, -31)!;
  assert.deepEqual([no.eta, no.hacia >= 268 && no.hacia <= 272, no.km > 70 && no.km < 100], [null, true, true]);
  assert.equal(nucleoCerca([n(-65, 270)], -60, -31), null);
});

const q = (mm: number, cape: number) => ({ mm, t: 20, cape });
const dia = (o: Partial<ModelDay> = {}) => ({ date: '2026-12-23', steps: 8, cape: 2500, ship: 1.5, shear: 25, shear01: 5, lr75: 7, pwat: 40, shearStorm: 25, windex: 50, tor: 0, capeStorm: 2500, tmax: 30, tmin: 20, peakHour: 8, gust: 10, fzl: 4000, precip: 10, partes: [q(0, 0), q(5, 2500), q(0, 0), q(0, 0)], ...o }) as unknown as ModelDay;

test('lo que ya pasó no se muestra como riesgo de ahora', () => {
  const r = { models: [{ days: [dia()] }, { days: [dia()] }] } as unknown as ModelsPointResponse, f = '2026-12-23';
  const tarde = Date.parse('2026-12-23T19:00:00Z'), manana = Date.parse('2026-12-23T12:00:00Z');
  assert.match(tiraHtml(r, f, null, manana), /Muy alto/);
  assert.doesNotMatch(tiraHtml(r, f, null, tarde), /Alto|alto|Medio|Bajo\b/);
  assert.match(diaSevero(r, [f], 0, tarde), /no se esperan más tormentas/);
  assert.doesNotMatch(diaSevero(r, [f], 0, manana), /no se esperan más/);
  assert.equal(peligrosEn([dia({ partes: undefined })], undefined, [2]), null);
  // Con datos viejos, sin partes, sigue valiendo lo del día.
  assert.match(tiraHtml({ models: [{ days: [dia({ partes: undefined })] }] } as unknown as ModelsPointResponse, f, null, tarde), /Tiempo severo hoy/);
});

test('mapa: el total de hoy cuenta desde ahora y el potencial no se mezcla con «Todo»', () => {
  const g = Object.fromEntries(CAPAS.map((k) => [k, new Uint8Array(NR)])) as Datos['g'], k = casilla(-64, -31);
  g.granizo[k] = 3; g.fgranizo[k] = 2; g.tormenta[k] = 3; g.p1[k] = 3; g.q2[k] = 3; g.u2[k] = 5;
  const d: Datos = { fecha: '2026-12-23', modelos: [], partes: [true, true, true, true], g };
  assert.deepEqual([nivelEn(d, 'todo', null, k), nivelEn({ ...d, desde: 2 }, 'todo', null, k), nivelEn(d, 'todo', 2, k)], [4, 0, 0]);
  assert.deepEqual([nivelEn(d, 'potencial', null, k), nivelEn({ ...d, desde: 3 }, 'potencial', null, k)], [5, 0]);
  assert.deepEqual(resumenZonas({ ...d, desde: 2 }, 'potencial', null, new Uint8Array(NR).fill(0), []), []);
});

test('las superceldas suman ráfagas un escalón abajo, y la hora de los modelos tiene margen', () => {
  const m = (partes: ModelDay['partes']) => dia({ windex: 20, partes }), a = [q(0, 0), q(0, 0), q(5, 2000), q(0, 0)], b = [q(0, 0), q(0, 0), q(0, 0), q(5, 2000)];
  const ds = [m(a), m(b)];
  assert.deepEqual([peligrosDia(ds).supercelda.c, peligrosDia(ds).rafagas.c], [3, 2]);
  assert.equal(peligrosDia(ds.map((d) => ({ ...d, shearStorm: 10 }))).rafagas.c, 0);
  assert.deepEqual(partesDe(ds).map((x) => x!.c), [0, 0, 2, 2]);
  // Seis horas en el medio ya no es la misma tormenta.
  assert.deepEqual(partesDe([m(a), m([q(5, 2000), q(0, 0), q(0, 0), q(0, 0)])]).map((x) => x!.c), [1, 0, 1, 0]);
});

test('el mapa de ayer: queda el primero, cuenta las severas y se borra al día siguiente', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'riesgo-')), h = new RiesgoHistoria(dir), t = Date.parse('2026-12-23T12:00:00Z'), DIA = 24 * 3600_000;
  const g = Object.fromEntries(CAPAS.filter((c) => !/^[fu]/.test(c)).map((k) => [k, Buffer.alloc(NR)])), k = casilla(-64, -31); // guardado por la versión anterior: sin fuerza
  g.granizo[k] = 3; g.p2[k] = 3;
  const r = (nombre: string) => JSON.stringify({ fecha: '2026-12-23', modelos: [{ nombre, run: '' }], partes: [true, true, true, true], capas: Object.fromEntries(Object.keys(g).map((c) => [c, g[c].toString('base64')])) });
  const n = (lon: number, clase: number) => ({ lon, lat: -31, clase }) as unknown as Nucleo, tarde = Date.parse('2026-12-23T19:00:00Z');
  await h.guardar(r('uno'), t);
  await h.guardar(r('dos'), t + 3600_000);
  await h.guardar(r('otro día'), t + DIA);
  await h.ver([n(-64, 3), n(-60, 3), n(-58, 2)], tarde);
  await h.ver([n(-62, 3)], tarde + 60_000);
  await h.ver([n(-63.9, 3)], tarde + 600_000);
  assert.equal(await h.ayer(t), null);
  const a = (await h.ayer(t + DIA))!;
  assert.deepEqual([a.riesgo.modelos[0].nombre, a.severas.map((s) => s.lon), acertadas(leer(a.riesgo), a.severas)], ['uno', [-64, -60], 1]);
  await h.limpiar(t + DIA);
  assert.equal((await readdir(dir)).length, 2);
  await h.limpiar(t + 2 * DIA);
  assert.equal((await readdir(dir)).length, 0);
  await rm(dir, { recursive: true });
});
