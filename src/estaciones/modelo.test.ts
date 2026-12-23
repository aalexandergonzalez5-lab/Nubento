import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import { fenomenos, octavosDe } from '../../server/providers/estaciones/metar.ts';
import { cielo, claveHtml, datosModelo, desdeZoom, ejemploSvg, nudos, octavos, pluma, presionMar, tiempo } from './modelo.ts';

const e = (x: Partial<EstacionMeteo>) => ({ temp: null, rocio: null, hum: null, viento: null, dir: null, rafaga: null, presion: null, presionEn: null, alt: null, cielo: null, ...x }) as EstacionMeteo;

test('modelo de estación: la pluma suma banderines, rayas largas y cortas', () => {
  assert.equal(nudos({ viento: 46, dir: 45 }), 25);
  assert.equal(nudos({ viento: 0, dir: null }), 0);
  assert.equal(nudos({ viento: 15, dir: null }), null, 'sin dirección no se dibuja');
  const n = (kt: number) => [(pluma(kt).match(/Z/g) ?? []).length, (pluma(kt).match(/L-13 /g) ?? []).length - (pluma(kt).match(/Z/g) ?? []).length, (pluma(kt).match(/L-7 /g) ?? []).length];
  assert.deepEqual([n(5), n(25), n(65)], [[0, 0, 1], [0, 2, 1], [1, 1, 1]]);
  // Hemisferio sur: con el palo al norte, todas las rayas a la izquierda.
  for (let kt = 5; kt <= 150; kt += 5) assert.ok(![...pluma(kt).matchAll(/L(-?[\d.]+) /g)].some((m) => Number(m[1]) > 0));
});

test('modelo de estación: nubes y tiempo presente de aeropuertos y del SMN', () => {
  assert.deepEqual([octavosDe(['SCT', 'OVC', 'FEW', '']), octavosDe(['CAVOK', '', '', '']), octavosDe(['', '', '', ''])], [8, 0, undefined]);
  assert.deepEqual(['Despejado', 'Algo nublado', 'Parcialmente nublado', 'Nublado', 'Cubierto con lluvia', 'Neblina', null].map((c) => octavos({ cielo: c })), [0, 2, 4, 6, 8, null, null]);
  assert.equal(octavos({ cielo: 'Tormenta', nubes: 4 }), 4);
  assert.deepEqual(['+TSRA', 'TS', 'TSGR', '-RA', 'RA', '+RA', 'DZ', 'SHRA', 'FG', 'BR', 'HZ', 'SN'].map((x) => tiempo(fenomenos(x))), ['tsr', 'ts', 'tsg', 'll1', 'll2', 'll3', 'lz', 'ch', 'nb', 'ne', 'br', 'ni']);
  assert.ok(cielo(null).lleno && !cielo(0).lleno, 'sin dato no se confunde con despejado');
});

test('modelo de estación: presión al mar y solo lo que se mide', () => {
  // Ezeiza, 20 m: ~2,3 hPa más que en la estación.
  assert.ok(Math.abs(presionMar(e({ presion: 1005.2, presionEn: 'est', alt: 20, temp: 25 }))! - 1007.5) < 0.2);
  assert.equal(presionMar(e({ presion: 850, presionEn: 'est', alt: 1500, temp: 20 })), null);
  const d = datosModelo(e({ temp: -0.4, viento: 20, dir: 90 }));
  assert.deepEqual([d.temp, d.rocio, d.pres, d.raf, d.kt, d.oct, d.tp], ['0', '', '', '', 10, null, null]);
});

test('modelo de estación: ninguna pisa a otra y la más completa entra primero', () => {
  const es = Array.from({ length: 120 }, (_, i) => ({ lon: -70 + (i % 12) * 0.9, lat: -45 + Math.floor(i / 12) * 1.7, puntos: i % 7 })), z = desdeZoom(es);
  const xy = (p: { lon: number; lat: number }, k: number) => [((p.lon + 180) / 360) * 512 * k, ((1 - Math.log(Math.tan(Math.PI / 4 + (p.lat * Math.PI) / 360)) / Math.PI) / 2) * 512 * k];
  for (const nivel of [3, 5, 7]) {
    const v = es.filter((_, i) => z[i] <= nivel).map((p) => xy(p, 2 ** nivel));
    assert.ok(v.length);
    for (let a = 0; a < v.length; a++) for (let b = 0; b < a; b++) assert.ok(Math.abs(v[a][0] - v[b][0]) >= 62 || Math.abs(v[a][1] - v[b][1]) >= 50);
  }
  assert.equal(es[z.indexOf(Math.min(...z))].puntos, 6);
  assert.ok(!/undefined|NaN/.test(ejemploSvg() + claveHtml()));
});
