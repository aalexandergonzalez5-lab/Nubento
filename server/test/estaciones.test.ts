import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enZona, humedadDe, rumbo, type EstacionMeteo } from '../../shared/estaciones.ts';
import { Estaciones, juntar } from '../providers/estaciones/index.ts';
import { csv, fenomenos, leerMetar, leerNombres, nombreAeropuerto } from '../providers/estaciones/metar.ts';
import { leerLista, leerTiempo, textoDelZip } from '../providers/estaciones/smn.ts';
import { leerEmasPy, leerInumet } from '../providers/estaciones/vecinas.ts';
import { dudosas } from '../providers/estaciones/index.ts';
import { fichaEstacion } from '../../src/estaciones/ficha.ts';
import { banda } from '../../src/estaciones/ver.ts';

const fx = (f: string) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures/estaciones', f)));
const txt = (f: string) => new TextDecoder().decode(fx(f));
const NOW = Date.parse('2026-12-21T21:40:00Z');
const smn = () => leerTiempo(textoDelZip(fx('smn-tiepre.zip')), leerLista(textoDelZip(fx('smn-estaciones.zip'))));
const metar = () => leerMetar(fx('metars.csv.gz'), leerNombres(fx('stations.json.gz')));

test('SMN: archivo real, hora argentina, coordenadas en grados y minutos', () => {
  const xs = smn();
  const e = xs.find((x) => x.id === 'smn-SAEZ')!;
  assert.deepEqual([e.temp, e.st, e.hum, e.viento, e.dir, e.presion, e.presionEn, e.cielo, e.t], [31.7, 34.4, 52, 13, 315, 1005.2, 'est', 'Nublado', '2026-12-21T18:00:00.000Z']);
  assert.ok(Math.abs(e.lat - -34.8167) < 1e-3 && Math.abs(e.lon - -58.5333) < 1e-3);
  assert.equal(xs.find((x) => x.nombre === 'Bahía Blanca')!.st, null, '"No se calcula"');
  assert.equal(xs.find((x) => x.nombre === 'Rivadavia')!.viento, 0, 'calma');
  assert.equal(xs.find((x) => x.nombre === 'Esquel')!.dir, null, 'direcciones variables');
  // Las parecidas no se mezclan, y las de nombre distinto se encuentran.
  for (const [n, id] of [['Córdoba', 'SACO'], ['Córdoba Observatorio', 'SACK'], ['Mendoza', 'SAME'], ['Mendoza Observatorio', 'SAMK'], ['Buenos Aires', 'SABA'], ['Aeroparque Buenos Aires', 'SABE'], ['Pcia. Roque Saenz Peña', 'SARS'], ['Mercedes', 'SATM']])
    assert.equal(xs.find((x) => x.nombre === n)?.id, `smn-${id}`, n);
  // Solo faltan las que el SMN no ubica en su lista (Cipolletti y Río Colorado).
  assert.equal(xs.length, 119);
  assert.throws(() => textoDelZip(new TextEncoder().encode('<html>403</html> .........')), /zip/);
});

test('METAR: solo los países de la zona, con humedad calculada y unidades', () => {
  const xs = metar();
  assert.ok(!xs.some((e) => /KJFK|SBBR|EGYP/.test(e.id)), 'Brasilia queda al norte del corte');
  const b = xs.find((e) => e.id === 'metar-SAZB')!;
  assert.deepEqual([b.temp, b.viento, b.dir, b.cielo, b.presion], [20, 26, 230, 'Tormenta con lluvia fuerte', 1004]);
  assert.ok(b.humCalc && b.hum! >= 93 && b.hum! <= 95);
  assert.deepEqual(['metar-SCEL', 'metar-SBPA', 'metar-SUMU', 'metar-SGAS'].map((id) => xs.find((e) => e.id === id)?.pais), ['CL', 'BR', 'UY', 'PY']);
  assert.equal(nombreAeropuerto('Buenos Aires/Pistarini Arpt'), 'Buenos Aires (Pistarini)');
  assert.deepEqual(csv('a,"b,""c""",d'), ['a', 'b,"c"', 'd']);
  assert.equal(fenomenos('-RA BR'), 'Lluvia débil, neblina');
  assert.equal(fenomenos('+TSRAGR'), 'Tormenta con lluvia fuerte, granizo');
  assert.equal(fenomenos('VCTS'), 'Tormenta en las cercanías');
  assert.equal(fenomenos(''), null);
});

test('Paraguay y Uruguay: archivos reales', () => {
  const py = leerEmasPy(txt('dmh.json'));
  const e = py.find((x) => Date.parse(x.t) > NOW - 3600_000 * 6)!;
  assert.ok(e.pais === 'PY' && e.temp! > 15 && e.temp! < 45);
  const uy = leerInumet(txt('inumet.html'));
  const c = uy.find((x) => x.nombre === 'Aeropuerto de Carmelo')!;
  // 8 nudos → 15 km/h; hora uruguaya (UTC−3)
  assert.deepEqual([c.temp, c.hum, c.viento, c.dir, c.presion, c.presionEn, c.t], [30.4, 69, 15, 195, 1005.4, 'mar', '2026-12-21T21:00:00.000Z']);
  assert.ok(!uy.some((x) => /Ant[aá]rtida/.test(x.nombre)));
  assert.equal(uy.find((x) => x.nombre === 'INIA Las Brujas')!.de, 'INIA');
  assert.ok(!uy.some((x) => x.pais === 'BR'), 'las del INMET vienen vacías en este archivo: no se muestran');
  assert.throws(() => leerInumet('<html></html>'), /formato/);
});

test('se juntan sin repetir: gana la lectura más nueva y las viejas no salen', () => {
  const p = { smn: smn(), metar: metar(), dmh: leerEmasPy(txt('dmh.json')), inumet: leerInumet(txt('inumet.html')) };
  const xs = juntar(p, NOW);
  assert.equal(new Set(xs.map((e) => e.id)).size, xs.length);
  const ez = xs.filter((e) => /SAEZ/.test(e.id));
  assert.equal(ez.length, 1);
  assert.deepEqual([ez[0].id, ez[0].red, ez[0].nombre, ez[0].temp], ['smn-SAEZ', 'METAR', 'Ezeiza', 28]);
  assert.ok(xs.every((e) => NOW - Date.parse(e.t) < 6 * 3600_000));
  assert.equal(juntar(p, NOW + 24 * 3600_000).length, 0);
});

test('si una fuente falla, las otras siguen', async () => {
  const s = new Estaciones(async (u) => {
    if (u.includes('smn.gob.ar')) throw new Error('HTTP 403 en ssl.smn.gob.ar');
    return fx(u.includes('stations') ? 'stations.json.gz' : u.includes('aviation') ? 'metars.csv.gz' : u.includes('meteorologia.gov.py') ? 'dmh.json' : 'inumet.html');
  });
  assert.equal(s.response(), null);
  await Promise.all((['smn', 'metar', 'dmh', 'inumet'] as const).map((k) => s.refresh(k)));
  const r = s.response(NOW)!;
  assert.equal(r.fuentes.find((f) => f.id === 'smn')!.ok, false);
  assert.ok(r.estaciones.some((e) => e.id === 'metar-SAEZ' && e.nombre === 'Buenos Aires (Pistarini)'));
});

test('termómetros rotos: se comparan con las vecinas', () => {
  const e = (id: string, temp: number, i: number, hace = 0) => ({ id, temp, t: new Date(NOW - hace * 3600_000).toISOString(), lat: -37 + i * 0.3, lon: -69 }) as EstacionMeteo;
  const xs = [28, 30, 27, 29, 31].map((t, i) => e(`v${i}`, t, i));
  assert.deepEqual([...dudosas([...xs, e('rota', 50, 5), e('fria', -30, 5), e('sierra', 12, 5), e('calor', 41, 5)])].sort(), ['fria', 'rota']);
  assert.equal(dudosas([...xs.slice(0, 3), e('sola', 50, 4)]).size, 0, 'con pocas vecinas no se opina');
  assert.equal(dudosas([...xs, e('siesta', 48, 5, 5)]).size, 0, 'una lectura de la tarde no se compara con las de la noche');
});

test('ficha: datos, antigüedad, y escapa lo que viene de afuera', () => {
  const e: EstacionMeteo = { id: 'inumet-1', red: 'INUMET', pais: 'UY', nombre: '<img src=x>', lon: -56, lat: -34.8, alt: null, t: new Date(NOW).toISOString(), temp: 31.7, rocio: 19.4, st: null, hum: 48, viento: 10, dir: 98, rafaga: 22, presion: null, presionEn: null, lluvia: { mm: 3.2, que: 'hora' }, cielo: null };
  const h = fichaEstacion(e, NOW);
  assert.ok(!h.includes('<img') && h.includes('INUMET') && h.includes('del este') && h.includes('22 km/h') && h.includes('3,2 mm en la última hora'));
  assert.ok(fichaEstacion({ ...e, t: new Date(NOW - 3 * 3600_000).toISOString() }, NOW).includes('est-v'));
});

test('zona, rumbo, humedad y colores', () => {
  assert.ok(enZona(-57.9, -19.3) && enZona(-46.6, -23.5) && !enZona(-47.9, -15.8) && !enZona(-58.9, -62.2));
  assert.deepEqual([rumbo(0), rumbo(359), rumbo(135), rumbo(225)], ['norte', 'norte', 'sudeste', 'sudoeste']);
  assert.equal(humedadDe(20, 20), 100);
  assert.ok(Math.abs(humedadDe(30, 20) - 55) <= 1);
  assert.deepEqual([banda(-40), banda(-0.1), banda(0), banda(39.9), banda(45)], [0, 1, 2, 9, 10]);
});
