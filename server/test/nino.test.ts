import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarCrecida, armarEnso, leerInforme, leerRoni, leerSemanas, Nino } from '../providers/rios/nino.ts';
import { inicioTemporada, temporada } from '../../shared/nino.ts';
import { conHoy, contra, ninoHtml } from '../../src/rios/nino.ts';
import { topsRioHtml } from '../../src/rios/tops.ts';
import type { EstacionRio } from '../../shared/rios.ts';

const NOW = Date.parse('2026-12-23T18:00:00Z');
const TRIM = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ'];
const roni = ['SEAS   YR  ANOM', ...Array.from({ length: 45 * 12 - 2 }, (_, i) => `${TRIM[i % 12]}  ${1982 + Math.floor(i / 12)}  ${(i % 12) / 10 - 0.5}`)].join('\n');
const semanas = [' Week          SST SSTA     SST SSTA     SST SSTA     SST SSTA', ...Array.from({ length: 60 }, () => ' 02SEP1981     20.6-0.1     24.8-0.1     26.5-0.2     28.3-0.3'), ' 16DEC2026     28.8 6.0     30.1 4.9     30.2 3.6     29.9 1.4'].join('\n');
const informe = '<p>10 de diciembre de 2026</p><b>Estatus del Sistema de alerta del ENSO: </b><a>Advertencia de El Ni&ntilde;o</a><p>&nbsp;</p><b>Sinopsis:&nbsp;</b> El Ni&ntilde;o fuerte es probable hasta enero-marzo 2027 (manteni&eacute;ndose con una probabilidad mayor al 81 &#37;), antes de debilitarse durante la primavera del hemisferio norte.<p>Durante noviembre, algo m&aacute;s.</p>';

test('El Niño: se leen los índices de la NOAA, con el signo pegado, y el informe en español', () => {
  assert.deepEqual(leerRoni('SON  2026  2.15\nSEAS YR ANOM\nXYZ 2026 1.0'), [[2026, 9, 2.15]]);
  const s = leerSemanas(semanas);
  assert.deepEqual([s.length, s[0], s.at(-1)], [61, ['1981-09-02', -0.2], ['2026-12-16', 3.6]]);
  assert.deepEqual(leerInforme(informe), { estado: 'Advertencia de El Niño', que: 'El Niño', fecha: '10 de diciembre de 2026', dice: 'El Niño fuerte es probable hasta enero-marzo 2027, antes de debilitarse durante nuestro otoño.' });
  assert.equal(leerInforme('<p>otra página</p>'), null, 'si cambia el formato no se inventa nada');
  const e = armarEnso(roni, semanas, informe, NOW)!;
  assert.deepEqual(e.anios.map((a) => a.n), ['1982-83', '1997-98', '2015-16', '2026-27']);
  assert.ok(e.anios.every((a) => a.x.length === 12) && e.anios[3].x[4] === null && e.anios[3].x[3] !== null);
  assert.equal(armarEnso('', semanas, informe, NOW), null);
});

test('crecidas: la temporada arranca en julio y se guarda lo más alto de cada 3 días', () => {
  assert.deepEqual([inicioTemporada(NOW), inicioTemporada(Date.parse('2027-06-30T12:00:00Z')), temporada('1999-07-01')], ['2026-07-01', '2026-07-01', '1999-00']);
  const h = (d: string, v: number): [number, number] => [Date.parse(`${d}T12:00:00-03:00`), v];
  assert.deepEqual(armarCrecida([h('2026-06-30', 9), h('2026-07-01', 1), h('2026-07-02', 3), h('2026-07-10', 2)], '2026-07-01'), { n: '2026-27', max: 3, dia: '2026-07-02', x: [3, null, null, 2] });
  assert.equal(armarCrecida([], '2026-07-01'), null);
  const c = (n: string, max: number) => ({ n, max, dia: '1983-07-18', x: [] });
  assert.equal(contra(8.13, [c('1982-83', 9.02), c('1997-98', 8.39), c('2015-16', 7.47)]), 'Ya está más alto que el pico de 2015-16. Le faltan 26 cm para el pico de 1997-98.');
  assert.match(contra(10, [c('1982-83', 9.02)]), /más que en todas/);
});

const est = (x: Partial<EstacionRio>): EstacionRio => ({ id: 'ina-19', fuente: 'INA', pais: 'AR', nombre: 'Corrientes', rio: 'Paraná', lon: -58.8, lat: -27.4, h: 8.13, t: '2026-12-23T12:00:00Z', dia: true, d24: 0.05, alerta: 6.5, evac: 7, estado: 3, ...x });

test('El Niño y los tops: si falla una fuente se muestra la otra, y la lectura de hoy entra en la curva', async () => {
  const n = new Nino(async () => { throw new Error('caída'); }, async () => [[Date.parse('2026-07-02T12:00:00Z'), 4]]);
  const r = await n.response(NOW), p = r.puertos.find((q) => q.id === 'ina-19')!;
  assert.equal(r.enso, null);
  assert.deepEqual([p.hist.map((q) => q.n), p.hist[0].max, p.ahora!.max], [['1982-83', '1997-98', '2015-16'], 9.02, 4]);
  const hoy = conHoy(p, est({}), NOW)!;
  assert.deepEqual([hoy.max, hoy.dia, hoy.x.at(-1), hoy.x[0]], [8.13, '2026-12-23', 8.13, 4]);
  assert.deepEqual(conHoy(p, est({ t: '2026-12-10T12:00:00Z' }), NOW)!.max, 4, 'un dato viejo no es el de hoy');
  const html = ninoHtml({ data: r, error: false, estaciones: [est({})], puerto: 'ina-19', now: NOW });
  assert.match(html, /no se pudo leer el informe/);
  assert.match(html, /8,13 m<\/b> hoy en Corrientes/);
  const t = topsRioHtml([est({}), est({ id: 'b', nombre: 'Goya', d24: 0.4, estado: 0, h: 3 })], 'crece', 30, NOW);
  assert.ok(t.indexOf('Goya') < t.indexOf('>Corrientes<'), 'primero el que más creció');
  assert.match(t, /1 en normal, 1 en evacuación/);
  assert.match(topsRioHtml([], 'crece', 30, NOW), /no hay mediciones/);
});
