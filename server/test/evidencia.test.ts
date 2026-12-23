import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenciaDe, preparar, type Contexto } from '../evidencia.ts';
import { claseDe, peligrosDe } from '../../shared/peligros.ts';
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { nucleosDe, vivoEn } from '../nucleos.ts';

const T = Date.parse('2026-12-23T20:00:00Z'), MIN = 60_000;
const caja = (lon: number, lat: number, d: number) => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d]] as [number, number][];
const storm = (x: Partial<SatStorm> = {}) => ({ id: 1, lon: -60, lat: -34, cx: -60, cy: -34, hull: caja(-60, -34, 0.3), areaKm2: 3000, minC: -70, flashes10: 50, perMin: 5, ot: null, uv: null, cool: null, motion: null, cape: null, signals: [], big: false, ...x }) as unknown as SatStorm;
const dia = (x: Partial<ModelDay> = {}) => ({ cape: 1500, ship: 0.6, shear: 14, shearStorm: 0, windex: 40, fzl: 3800, ...x }) as unknown as ModelDay;
const est = (x: Partial<EstacionMeteo> = {}) => ({ id: 'a', nombre: 'Junín', lon: -60, lat: -34, alt: 80, t: new Date(T - 10 * MIN).toISOString(), temp: 25, hum: 60, rafaga: null, lluvia: null, cielo: null, ...x }) as unknown as EstacionMeteo;
const con = (es: EstacionMeteo[], x: Partial<Contexto> = {}, antes: [number, number | null][] = [], m = { temp: 25, hum: 60 }): Contexto => ({ estaciones: preparar(es, () => antes, () => m), avisos: [], sondeos: null, frentes: [], ...x });
const pel = (c: Contexto, s = storm(), d = dia(), r?: number) => peligrosDe(s, d, null, evidenciaDe(c, s, d, T, r));

test('evidencia: sin estaciones, viejas, lejos o tranquilas, la tormenta queda exactamente igual', () => {
  const fuerte = storm({ perMin: 50, ot: { n: 2, minC: -80, maxDiffK: 12 }, uv: { diffK: 8, km: 20 }, signals: ['ot', 'uv'] }), d = dia({ ship: 2, shear: 26, shearStorm: 26 }), solo = peligrosDe(fuerte, d);
  assert.equal(claseDe(fuerte, solo), 3);
  for (const es of [[], [est({ rafaga: 10, temp: 12, hum: 30 })], [est({ rafaga: 120, t: new Date(T - 3 * 60 * MIN).toISOString() })], [est({ rafaga: 120, lat: -35.4 })], [est({ temp: null, hum: null })]])
    assert.deepEqual(pel(con(es), fuerte, d), solo);
});

test('evidencia: lo medido sube la tormenta aunque el satélite no vea señales', () => {
  const p = pel(con([est({ rafaga: 96 })]));
  assert.equal(p.rafagas.c, 3);
  assert.equal(claseDe(storm(), p), 3);
  assert.deepEqual(p.abajo, ['ráfagas muy fuertes en Junín']);
  assert.equal(claseDe(storm(), pel(con([est({ rafaga: 80 })]))), 1);
  const g = pel(con([est({ cielo: 'Tormenta con lluvia fuerte, granizo' })]));
  assert.deepEqual([g.granizo.c, claseDe(storm(), g)], [3, 2]);
  assert.equal(pel(con([est({ cielo: 'Granizo chico' })])).granizo.c, 2);
  // Una nube sin rayos no es una tormenta: la ráfaga no es de ella.
  assert.equal(evidenciaDe(con([est({ rafaga: 96 })]), storm({ flashes10: 0 }), dia(), T), null);
});

test('evidencia: la estación por donde la tormenta ya pasó también cuenta', () => {
  const e = est({ rafaga: 96, lon: -60.75, t: new Date(T - 40 * MIN).toISOString() });
  assert.equal(pel(con([e]), storm()).abajo, undefined);
  assert.equal(pel(con([e]), storm({ motion: { kmh: 70, heading: 90 } })).rafagas.c, 3);
});

test('evidencia: bajón de temperatura, aire con más energía, globo y ACP', () => {
  const antes: [number, number][] = [[T - 60 * MIN, 33]];
  assert.ok(evidenciaDe(con([est({ temp: 24 })], {}, antes), storm(), dia(), T)!.bajon);
  const dos = [est({ id: 'b', lon: -60.6, temp: 31, hum: 65 }), est({ id: 'c', lon: -59.4, temp: 31, hum: 65 })];
  assert.ok(evidenciaDe(con(dos), storm(), dia(), T)!.aire);
  assert.equal(evidenciaDe(con(dos.slice(1)), storm(), dia(), T), null, 'una sola no alcanza');
  assert.equal(evidenciaDe(con(dos.map((e) => ({ ...e, cielo: 'Lluvia' }))), storm(), dia(), T), null, 'el aire de la lluvia no sirve');
  const sondeos = { estaciones: [{ nombre: 'Ezeiza', lon: -58.5, lat: -34.8, sondeos: [{ t: new Date(T - 8 * 60 * MIN).toISOString(), cape: 3000, techo: 100 }] }] } as never;
  assert.ok(evidenciaDe(con([], { sondeos }), storm(), dia(), T)!.aire);
  assert.equal(evidenciaDe(con([], { sondeos }), storm(), dia({ cape: 2800 }), T), null);
  const acp = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...caja(-60, -34, 0.5), [-60.5, -34.5]]] }, properties: { kind: 'acp', event: 'TORMENTAS FUERTES', description: 'CON GRANIZO', onset: null, expires: new Date(T + 60 * MIN).toISOString() } } as never;
  const p = pel(con([], { avisos: [acp] }));
  assert.deepEqual([p.granizo.c, p.rafagas.c, claseDe(storm(), p)], [2, 1, 1]);
  const sev = { ...(acp as object), properties: { ...(acp as { properties: object }).properties, event: 'TORMENTAS SEVERAS' } } as never;
  assert.equal(claseDe(storm(), pel(con([], { avisos: [sev] }))), 3);
});

test('evidencia: en un sistema enorme va a la celda que tiene la estación, y de ahí al lugar', () => {
  const s = storm({ big: true, hull: caja(-60, -32, 4), motion: null }), c = con([est({ rafaga: 96 })]);
  const ns = nucleosDe([s], [{ lon: -60, lat: -34, r: 15, perMin: 10, motion: null }, { lon: -61, lat: -30, r: 15, perMin: 10, motion: null }] as never, (x, r) => pel(c, x, dia(), r));
  assert.deepEqual(ns.map((n) => n.clase), [3, 0]);
  assert.deepEqual(vivoEn(ns, -60, -34)!.abajo, ['ráfagas muy fuertes en Junín']);
});

test('ACP con «ocasional caída de granizo»: sube a baja, no a media', () => {
  const acp = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...caja(-60, -34, 0.5), [-60.5, -34.5]]] }, properties: { kind: 'acp', event: 'TORMENTAS FUERTES', description: 'CON GRANIZO', onset: null, expires: new Date(T + 60 * MIN).toISOString() } } as never;
  const de = (description: string) => evidenciaDe({ ...con([]), avisos: [{ ...(acp as object), properties: { ...(acp as { properties: object }).properties, description } } as never] }, storm(), dia(), T)?.acp?.granizo;
  assert.equal(de('CON RAFAGAS Y OCASIONAL CAIDA DE GRANIZO'), 1);
  assert.equal(de('CON RAFAGAS Y GRANIZO'), 2);
  assert.equal(de('CON RAFAGAS'), 0);
});
