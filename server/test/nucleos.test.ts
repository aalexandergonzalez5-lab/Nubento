import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claseDe, clasePor, CLASE_TEXT, peligrosDe, type Peligros } from '../../shared/peligros.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { llegaEn, nucleosDe, riesgoVivo, vivoEn } from '../nucleos.ts';
import { tormentasDe } from '../inicio.ts';
import { leerVivo, nivelEn } from '../../src/inicio/riesgo-cuentas.ts';
import { riesgosDe } from '../../src/inicio/severo.ts';
import { veredicto } from '../../src/inicio/texto.ts';
import { CAJA } from '../../shared/riesgo.ts';

const caja = (lon: number, lat: number, d: number): [number, number][] => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d]];
const storm = (x: Partial<SatStorm> = {}) => ({
  id: 1, lon: -62, lat: -31, cx: -60, cy: -28, hull: caja(-60, -28, 5), areaKm2: 5e5, minC: -85, flashes10: 7000, perMin: 700, big: true, motion: null, cool: null, jump: null, cape: null, mega: null, place: 'X',
  ot: { n: 1, minC: -85, maxDiffK: 14 }, uv: { diffK: 8, km: 30 }, topes: [[-62, -31, 14]], signals: ['ot', 'uv'], ...x,
}) as unknown as SatStorm;
const dia = { cape: 4000, ship: 1.7, shear: 28, shearStorm: 28, windex: 40, fzl: 4000, lr75: 7.6, rota: 4 } as unknown as ModelDay;
const pel = (s: SatStorm): Peligros => peligrosDe(s, dia);
const celdas = [
  { lon: -62, lat: -31, r: 20, perMin: 45, motion: { kmh: 60, heading: 90 } },
  { lon: -58, lat: -25, r: 15, perMin: 4, motion: { kmh: 60, heading: 90 } },
];
const ns = nucleosDe([storm()], celdas, pel);

test('clase: de tormenta a severa; con rayos solos no alcanza para severa', () => {
  assert.deepEqual([clasePor(0, 0, false), clasePor(1, 0, false), clasePor(0, 2, false), clasePor(1, 2, true), clasePor(2, 1, true)], [0, 1, 1, 2, 3]);
  assert.equal(clasePor(0, 1, false), 0, 'lluvia con algunos rayos: tormenta, sin apellido');
  assert.equal(claseDe({ signals: [], perMin: 200, big: false, ot: null }), 1);
  assert.equal(CLASE_TEXT[3], 'Tormenta severa');
});

test('núcleos: un sistema enorme se abre en sus celdas y las señales van a la que tiene el tope encima', () => {
  assert.deepEqual(ns.map((n) => n.clase), [3, 0]);
  assert.ok(ns[0].pel.granizo.c === 3 && ns[0].pel.supercelda.c === 3);
  // La otra, con pocos rayos y sin topes: el aire solo no la pasa de «baja».
  assert.ok(ns[1].pel.granizo.c <= 1 && ns[1].pel.supercelda.c <= 1);
});

test('núcleos: llega a lo que tiene adelante, no a lo de atrás ni al costado', () => {
  assert.equal(llegaEn(ns[0], -62, -31), 0);
  const eta = llegaEn(ns[0], -61, -31)!;
  assert.ok(eta > 50 && eta < 80, String(eta));
  assert.equal(llegaEn(ns[0], -63, -31), null);
  assert.equal(llegaEn(ns[0], -61, -30), null);
  assert.equal(vivoEn(ns, -61.3, -31)!.granizo.c, 3);
  // A más de 45 minutos es menos seguro.
  assert.equal(vivoEn(ns, -61, -31)!.granizo.c, 2);
  assert.equal(vivoEn(ns, -55, -35), null);
});

test('nube alargada: la hora de llegada es la de los rayos, no la del borde de la nube; y el aire solo no la hace fuerte', () => {
  // 23/12/2026, La Matanza: el borde a pocos km y los rayos a 100, con 1,2 por minuto.
  const s = storm({ lon: -60, lat: -34.8, cx: -59.4, cy: -34.8, hull: [[-60.2, -35], [-58.7, -34.9], [-58.7, -34.7], [-60.2, -34.6]], areaKm2: 3443, big: false, perMin: 1.2, flashes10: 12, minC: -63, ot: null, uv: null, topes: [], signals: [], motion: { kmh: 71, heading: 90 } });
  const n = nucleosDe([s], [{ lon: -60, lat: -34.8, r: 12, perMin: 1.2, motion: { kmh: 71, heading: 90 } }], pel), [t] = tormentasDe([s], -58.6, -34.8, undefined, n);
  assert.ok(t.eta! > 70, String(t.eta));
  assert.equal(t.clase, 0);
  assert.doesNotMatch(t.riesgos!, /granizo|ráfagas/);
  assert.ok(n[0].pel.granizo.c <= 1);
});

test('inicio: con el centro del sistema a 300 km, la parte severa que viene igual cuenta; donde no llega, no se exagera', () => {
  const [t] = tormentasDe([storm()], -61, -31, undefined, ns);
  assert.equal(t.clase, 3);
  assert.ok(t.eta! > 50);
  assert.match(t.riesgos!, /granizo/);
  const [u] = tormentasDe([storm()], -57, -30, undefined, ns);
  assert.equal(u.eta, null);
  assert.doesNotMatch(u.riesgos ?? '', /granizo|ráfagas/);
});

test('riesgo de hoy: vale lo más probable entre los modelos y la tormenta que viene', () => {
  const de = (v: Parameters<typeof riesgosDe>[1]) => Object.fromEntries(riesgosDe([], v).map((r) => [r.id, r]));
  const sin = de(null), con = de(vivoEn(ns, -61.3, -31));
  assert.deepEqual([sin.granizo.c, con.granizo.c, con.supercelda.c, con.lluvia.c], [0, 3, 3, ns[0].pel.intensa!.c]);
  assert.match(con.granizo.texto, /pelota de golf/);
  const v = leerVivo(riesgoVivo(ns, Date.parse('2026-12-23T19:00:00Z')), '2026-12-23')!, N = CAJA.ni * CAJA.nj;
  const d = { fecha: '', modelos: [], partes: [], v, g: new Proxy({}, { get: () => new Uint8Array(N) }) } as unknown as Parameters<typeof nivelEn>[0];
  const k = Math.round((CAJA.norte + 31) / CAJA.paso) * CAJA.ni + Math.round((-61.25 - CAJA.oeste) / CAJA.paso);
  // Las 19 UTC son las 16: solo la tarde.
  assert.deepEqual([nivelEn(d, 'todo', null, k), nivelEn(d, 'granizo', 2, k), nivelEn(d, 'granizo', 3, k), nivelEn(d, 'lluvia', null, k)], [5, 5, 0, ns[0].rg.lluvia]);
  assert.deepEqual([con.granizo.r, con.granizo.pal], [5, 'Muy alto']);
});

test('el cartel del inicio nombra la tormenta por lo fuerte que es, también con rayos encima', () => {
  const de = (lon: number) => veredicto({ now: Date.parse('2026-12-23T19:00:00Z'), p: { lon, lat: -31 }, avisos: [], modelos: null, inicio: { vivo: vivoEn(ns, lon, -31), tormentas: { hora: '', lista: tormentasDe([storm()], lon, -31, undefined, ns) }, rayos: { complete: true, nearest: { km: 5, minAgo: 1 }, within: { km: 16, n: 9, lastMin: 1 } } } as never });
  assert.match(de(-61.3).titulo, /^Viene una tormenta severa/);
  assert.match(de(-61.3).texto, /^Llegaría entre las .* y las .*Podría traer granizo, /);
  assert.match(de(-62).titulo, /^Tormenta severa en tu zona/);
});

test('una celda común, sola y con pocos rayos: no pinta el mapa de riesgo ni se da por segura', () => {
  const s = storm({ id: 2, big: false, areaKm2: 800, perMin: 1.5, flashes10: 15, minC: -58, cx: -62, cy: -31, hull: caja(-62, -31, 0.2), ot: null, uv: null, topes: [], signals: [], motion: { kmh: 50, heading: 90 } });
  const c = (o = {}) => nucleosDe([s], [{ lon: -62, lat: -31, r: 12, perMin: 1.5, motion: { kmh: 50, heading: 90 }, ...o } as never], pel);
  assert.ok(Object.values(c()[0].rg).every((g) => g <= 2), JSON.stringify(c()[0].rg));
  const v = vivoEn(c(), -61.5, -31)!;
  assert.deepEqual([v.firme, v.baja], [false, false]);
  assert.ok(Object.values(v.r!).every((g) => g <= 1));
  assert.equal(vivoEn(c({ tend: -1.4, antes: 6, motion: { kmh: 25, heading: 90 } }), -61.5, -31), null, 'lenta y apagándose: no se dice que viene');
  assert.equal(c({ tend: -0.8, antes: 6 })[0].baja, true);
  // Muchos rayos y de frente: ahí sí.
  assert.equal(vivoEn(c({ perMin: 12, tend: 0.3 }), -61.5, -31)!.firme, true);
});
