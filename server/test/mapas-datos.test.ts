import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseNubes, bulboHumedo, deltaT, frioViento, indiceCalor, ith, lectura, rocioDe, sensacion, tres30 } from '../../src/estaciones/calculos.ts';
import { colorDe, interpolar } from '../../src/estaciones/mancha.ts';
import { TEMPS, VISTAS, corto, filtrar, recientes, resumenVista, verHtml, vistaDe } from '../../src/estaciones/ver.ts';
import { VISTAS_RIO, diasHastaAlerta, verRiosHtml, vistaRio } from '../../src/rios/ver.ts';
import { orden, perfilHtml, puertos } from '../../src/rios/perfil.ts';
import { curvaSvg, miniSvg } from '../../src/rios/curva.ts';
import { cada3, cambio } from '../providers/rios/ina.ts';
import { resumir } from '../providers/estaciones/resumen.ts';
import type { EstacionMeteo, PuntoHist } from '../../shared/estaciones.ts';
import { alDia, type EstacionRio } from '../../shared/rios.ts';

const H = 3600_000, NOW = Date.parse('2026-12-23T18:00:00Z');
const cerca = (a: number | null, b: number, d: number) => assert.ok(a !== null && Math.abs(a - b) <= d, `${a} no es ~${b}`);
const est = (o: Partial<EstacionMeteo> = {}) => ({ id: 'a', red: 'SMN', nombre: 'Junín', lon: -60, lat: -34, alt: 80, t: new Date(NOW).toISOString(), temp: 25, hum: 50, rocio: null, viento: 10, st: null, ...o }) as unknown as EstacionMeteo;
const rio = (o: Partial<EstacionRio> = {}): EstacionRio => ({ id: 'ina-1', fuente: 'INA', pais: 'AR', nombre: 'Goya', rio: 'Paraná', lon: -59.3, lat: -29.1, h: 5, t: new Date(NOW - H).toISOString(), dia: false, d24: 0.1, alerta: 5.2, evac: 5.7, estado: 0, ...o });

test('cuentas: valores de las tablas publicadas', () => {
  cerca(rocioDe({ temp: 25, hum: 50, rocio: null }), 13.9, 0.1);
  // Tabla del NWS: 90 °F con 70 % se sienten 105 °F (106 con la fórmula).
  cerca(indiceCalor(32.22, 70) * 1.8 + 32, 105.5, 1);
  // Tabla canadiense: -10 °C con 30 km/h, -20.
  cerca(frioViento(-10, 30), -20, 0.6);
  // Stull 2011: 20 °C con 50 %, 13,7 °C.
  cerca(bulboHumedo(20, 50), 13.7, 0.1);
  cerca(deltaT(est({ temp: 20 })), 6.3, 0.1);
  cerca(baseNubes(est()), 1.39, 0.02);
  cerca(ith(est({ temp: 32, hum: 60 })), 82.7, 0.5);
  assert.deepEqual([tres30(est({ temp: 36, hum: 20, viento: 35 })), tres30(est()), tres30(est({ hum: null }))], [3, 0, null]);
  assert.deepEqual([sensacion(est({ st: 31 })), sensacion(est({ temp: 20 })), sensacion(est({ temp: 30, hum: null }))], [31, 20, null]);
});

test('estaciones: cambios contra 3 y 24 h, y nada si falta la lectura de esa hora', () => {
  const ps: PuntoHist[] = Array.from({ length: 26 }, (_, i) => [NOW - (25 - i) * H, i, null, null, null, null, 1010 - i]);
  const r = resumir(ps, NOW);
  assert.deepEqual([r.dt3?.[0], r.dt24?.[0], r.dp3?.[0]], [3, 24, -3]);
  const corto2 = resumir(ps.slice(-2), NOW);
  assert.deepEqual([corto2.dt3, corto2.dt24, corto2.dp3], [undefined, undefined, undefined]);
});

test('estaciones: cada mapa tiene explicación, colores en orden y panel sano', () => {
  const es = [est({ nombre: '<b>' }), est({ id: 'b', temp: 36, hum: 15, viento: 40, mod: -4, r: { dt24: [-6, NOW], dt3: [-7, NOW], dp3: [2.5, NOW] } })];
  for (const v of VISTAS) {
    assert.ok(v.guia.length > 30, v.id);
    assert.ok(v.escala.every((x, i) => !i || x[0] > v.escala[i - 1]![0]), v.id);
    assert.ok(!v.pasos || v.pasos.length === v.escala.length, v.id);
    assert.ok(!verHtml(v, '', filtrar(es, v, ''), NOW).includes('<b>:'), v.id);
  }
  const x = vistaDe('dt24');
  assert.deepEqual([corto(4.2, x), corto(-3.6, x), corto(0.2, x)], ['+4', '−4', '0']);
  assert.match(resumenVista(vistaDe('temp'), filtrar(es, vistaDe('temp'), '')), /&lt;b&gt;/);
  assert.match(lectura(es[1]!).join(' '), /bajó 7 °C en 3 horas/);
});

test('en el mapa va lo medido hace poco; lo viejo, solo en las sumas largas', () => {
  const es = [est(), est({ id: 'v', t: new Date(NOW - 3 * H).toISOString() })];
  assert.deepEqual(recientes(es, vistaDe('temp'), NOW).map((e) => e.id), ['a']);
  assert.equal(recientes(es, vistaDe('mm72'), NOW).length, 2);
  assert.match(verHtml(vistaDe('temp'), '', filtrar(es, vistaDe('temp'), ''), NOW, true, { n: 1, on: false }), /Mostrar datos viejos/);
  assert.deepEqual([alDia(rio(), NOW), alDia(rio({ t: new Date(NOW - 13 * H).toISOString() }), NOW), alDia(rio({ dia: true, t: new Date(NOW - 30 * H).toISOString() }), NOW), alDia(rio({ t: null }), NOW)], [true, false, true, true]);
});

test('fondo de color: respeta lo medido y no pinta lejos', () => {
  const t0 = performance.now();
  const { v, a } = interpolar([{ lon: -60, lat: -34, v: 10 }, { lon: -59, lat: -34, v: 30 }], 170);
  assert.ok(performance.now() - t0 < 500);
  const on = [...a.keys()].filter((k) => a[k]);
  assert.ok(on.length > 100 && on.length < 3000);
  assert.ok(on.every((k) => v[k]! >= 10 && v[k]! <= 30));
  assert.deepEqual(colorDe(TEMPS)(99), [134, 25, 143]);
});

test('ríos: cambio, curva chiquita y mapas', () => {
  const obs = Array.from({ length: 25 }, (_, i): [number, number] => [NOW - (24 - i) * H, i / 10]);
  assert.equal(Math.round(cambio(obs, 3, 1)! * 10), 3);
  assert.deepEqual(cada3(obs), [0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4]);
  assert.equal(cada3(obs.slice(-2))[0], null);
  assert.match(miniSvg([1, null, 2]), /circle/);
  // Faltan 20 cm y sube 10 por día.
  assert.equal(Math.round(diasHastaAlerta(rio(), NOW)!), 2);
  assert.equal(diasHastaAlerta(rio({ d24: 0 }), NOW), null);
  assert.equal(diasHastaAlerta(rio({ rio: 'Río de la Plata' }), NOW), null, 'ahí manda la marea');
  // El INA dice que no llega: vale eso y no la cuenta simple.
  assert.equal(diasHastaAlerta(rio({ pr: { max: 5.1, t: '', emitido: '', alerta: null } }), NOW), null);
  assert.equal(diasHastaAlerta(rio({ t: new Date(NOW - 72 * H).toISOString() }), NOW), null);
  assert.equal(vistaRio('falta').tx(vistaRio('falta').de(rio(), NOW)!), 'faltan 20 cm');
  for (const v of VISTAS_RIO) assert.match(verRiosHtml(v.id, [rio()], NOW), /aria-pressed="true"/);
});

test('perfil: de río arriba a río abajo, también donde el Paraná va hacia el oeste', () => {
  const p = (nombre: string, lon: number, lat: number, h = 5) => rio({ id: nombre, nombre, lon, lat, h });
  const xs = [p('Rosario', -60.6, -32.9), p('Corrientes', -58.8, -27.47), p('Goya', -59.3, -29.1, 6), p('Posadas', -55.9, -27.37), p('Iguazú', -54.6, -25.6), p('Ituzaingó', -56.7, -27.6), p('Empedrado', -58.8, -27.95)];
  assert.deepEqual(puertos(xs, 'Paraná', NOW).map((e) => e.nombre), ['Iguazú', 'Posadas', 'Ituzaingó', 'Corrientes', 'Empedrado', 'Goya', 'Rosario']);
  assert.ok(orden('Uruguay', p('x', -58, -30)) < orden('Uruguay', p('y', -58, -31)));
  assert.match(perfilHtml(xs, 'Paraná', NOW), /<b>1 de 7<\/b>/);
});

test('curva del río: zonas de alerta, pico y pronóstico sin NaN', () => {
  const svg = curvaSvg({ id: 'ina-1', medido: [[NOW - 48 * H, 4], [NOW - 24 * H, 5.4], [NOW, 5]], previsto: [[NOW + 24 * H, 5.6, 5.4, 5.8]], niveles: [{ nombre: 'Alerta', h: 5.2, estado: 2 }, { nombre: 'Evacuación', h: 5.7, estado: 3 }], h: 5, t: null }, NOW);
  assert.ok(!svg.includes('NaN') && svg.includes('5,40 m') && svg.includes('5,60 m') && svg.includes('opacity=".11"'));
});
