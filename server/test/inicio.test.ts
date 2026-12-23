import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcular, nombreFase } from '../../src/inicio/astro.ts';
import { ahoraDatos, beaufort, estacionHtml, presionMar, rocioDe, SIN_ESTACION } from '../../src/inicio/numeros.ts';
import { humedadDe } from '../../shared/estaciones.ts';
import { cambioLuz, contraAyer, duracion, nubes, rayoCerca, veredicto } from '../../src/inicio/texto.ts';
import { estacionesDe, rayosDe, tormentasDe } from '../inicio.ts';
import type { EstacionMeteo, PuntoHist } from '../../shared/estaciones.ts';
import type { InicioResponse } from '../../shared/inicio.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';

const NOW = Date.parse('2026-12-21T22:30:00Z');
const cerca = (t: number | null, iso: string, min: number) => assert.ok(t !== null && Math.abs(t - Date.parse(iso)) <= min * 60_000, `${t && new Date(t).toISOString()} ≠ ${iso}`);
const P = { lon: -58.4, lat: -34.6 };

test('astronomía: solsticio, luna llena y salida y puesta del Sol en Buenos Aires', () => {
  const a = calcular(P.lat, P.lon, NOW);
  cerca(a.sol.sale, '2026-12-21T08:37:00Z', 2);
  cerca(a.sol.sePone, '2026-12-21T23:06:00Z', 2);
  // Al mediodía solar: 90 − 34,6 + 23,44.
  assert.ok(Math.abs(a.sol.medio.alt - 78.84) < 0.1);
  cerca(a.luna.fases[0].t, '2026-12-24T01:28:00Z', 3);
  assert.equal(a.luna.fases[0].q, 2);
  assert.equal(a.luna.nombre, 'Gibosa creciente');
  // El 6 de febrero de 2027 hay un eclipse anular en el sur de Sudamérica: en Buenos Aires, parcial.
  assert.equal(new Date(a.eclipses[0].t).toISOString().slice(0, 10), '2027-02-06');
  assert.equal(a.eclipses[0].tipo, 'parcial');
  assert.equal(calcular(P.lat, P.lon, Date.parse('2026-12-21T20:00:00Z')).estacion.nombre, 'el verano');
  assert.equal(a.estacion.nombre, 'el otoño');
});

test('astronomía: la Luna creciente se ve iluminada del lado del Sol (izquierda, en el hemisferio sur)', () => {
  const a = calcular(P.lat, P.lon, Date.parse('2026-12-17T23:30:00Z'));
  assert.ok(a.luna.ilum > 0.45 && a.luna.ilum < 0.65, String(a.luna.ilum));
  assert.ok(a.luna.limbo > 180 && a.luna.limbo < 360, String(a.luna.limbo));
});

test('astronomía: no falla en los extremos de la zona ni de noche', () => {
  for (const lat of [-55.9, -18.5]) for (let h = 0; h < 24; h += 5) assert.ok(calcular(lat, -65, NOW + h * 3600_000).sol.sale);
});

test('fases con nombre y textos cortos', () => {
  assert.deepEqual([0, 45, 90, 130, 180, 230, 270, 300, 357].map(nombreFase), ['Luna nueva', 'Luna creciente', 'Cuarto creciente', 'Gibosa creciente', 'Luna llena', 'Gibosa menguante', 'Cuarto menguante', 'Luna menguante', 'Luna nueva']);
  assert.equal(duracion(31 * 60_000), '31 min');
  assert.equal(duracion(3600_000 * 2 - 10_000), '2 h 0 min');
  assert.equal(cambioLuz(-95_000), '1 min 35 s menos que ayer');
  assert.equal(nubes('Parcialmente nublado'), 0.4);
  assert.equal(nubes('Cubierto con lluvia'), 1);
  assert.equal(nubes('Despejado'), 0);
  const ps: PuntoHist[] = [[NOW - 24 * 3600_000, 20.2, null, null, null, null, null], [NOW, 24, null, null, null, null, null]];
  assert.equal(contraAyer(24, NOW, ps), '4° más que ayer a esta hora');
  assert.equal(contraAyer(24, NOW + 3 * 3600_000, ps), null, 'sin lectura de ayer a esa hora no se compara');
});

const est = (id: string, lon: number, lat: number, x: Partial<EstacionMeteo> = {}) => ({ id, red: 'SMN', pais: 'AR', nombre: id, lon, lat, alt: 0, t: new Date(NOW - 1800_000).toISOString(), temp: 20, rocio: null, st: null, hum: 50, viento: 10, dir: 0, rafaga: null, presion: null, presionEn: null, lluvia: null, cielo: null, ...x }) as EstacionMeteo;

test('estación del lugar: la más cercana con datos completos y recientes', () => {
  const r = estacionesDe([
    est('pobre', -58.41, -34.6, { viento: null, hum: null }), est('buena', -58.5, -34.6), est('vieja', -58.4, -34.6, { t: new Date(NOW - 3 * 3600_000).toISOString() }), est('lejos', -58.4, -35.4),
  ], P.lon, P.lat, NOW);
  assert.equal(r.estacion?.id, 'buena');
  assert.deepEqual(r.vecinas.map((v) => v.id), ['lejos']);
  assert.equal(estacionesDe([est('lejos', -58.4, -36)], P.lon, P.lat, NOW).estacion, null);
});

const storm = (x: Partial<SatStorm>): SatStorm => ({ id: 1, lon: -59.4, lat: -34.6, cx: -59.4, cy: -34.6, areaKm2: 900, minC: -60, flashes10: 30, perMin: 3, rates: null, jump: null, jumpOk: true, ot: null, uv: null, mega: null, cool: null, motion: { kmh: 40, heading: 90 }, ageMin: 30, cape: null, place: null, hull: [[-59.6, -34.4], [-59.2, -34.4], [-59.2, -34.8], [-59.6, -34.8]], signals: [], big: false, ...x });
const base = (x: Partial<InicioResponse> = {}): InicioResponse => ({ ia: false, generado: '', estacion: null, vecinas: [], tormentas: { hora: '', lista: [] }, rayos: { latest: '', complete: true, nearest: null, within: null }, puntos: [], rayosN: 0, total: { tormentas: 0, rayos: 0, estaciones: 0, riosAltos: 0 }, ...x });
const ver = (inicio: InicioResponse | null, avisos: never[] | null = []) => veredicto({ now: NOW, p: P, inicio, avisos, modelos: null });

test('tormentas alrededor: la que viene tiene hora, la que se va no; sin rayos no cuenta', () => {
  const [v] = tormentasDe([storm({})], P.lon, P.lat);
  assert.ok(v.eta! > 80 && v.eta! < 130 || v.eta === null);
  const cercaV = tormentasDe([storm({ motion: { kmh: 80, heading: 90 } })], P.lon, P.lat)[0];
  assert.ok(cercaV.eta! > 40 && cercaV.eta! < 65, String(cercaV.eta));
  assert.equal(tormentasDe([storm({ motion: { kmh: 80, heading: 270 } })], P.lon, P.lat)[0].eta, null);
  assert.equal(tormentasDe([storm({ flashes10: 0 })], P.lon, P.lat).length, 0);
  assert.equal(ver(base({ tormentas: { hora: '', lista: [cercaV] } })).titulo, 'Viene una tormenta');
});

test('lo que dice la pantalla: nunca «tranquilo» si faltan datos', () => {
  assert.equal(ver(base()).tono, 'calmo');
  assert.equal(ver(null).tono, 'info');
  assert.equal(ver(base({ tormentas: null })).tono, 'info');
  assert.equal(ver(base({ rayos: null })).tono, 'info');
  assert.equal(ver(base(), null).tono, 'info');
  const r = ver(base({ rayos: { latest: '', complete: true, nearest: { km: 8, minAgo: 4, lon: 0, lat: 0 }, within: { km: 16, n: 3, lastMin: 4 } } }));
  assert.equal(r.tono, 'rojo');
  assert.match(r.texto, /26 min/);
});

test('rayos alrededor: raleados, pero contados todos', () => {
  const r = rayosDe([{ lon: -58.4, lat: -34.7, t: NOW - 600_000 }, { lon: -58.401, lat: -34.701, t: NOW - 60_000 }, { lon: -62, lat: -34.6, t: NOW }], P.lon, P.lat, NOW);
  assert.equal(r.n, 2);
  assert.deepEqual(r.puntos, [[-58.4, -34.7, 1]]);
});

test('el renglón del rayo más cercano: lejos, cerca, ninguno y sin datos', () => {
  const n = { km: 95.2, minAgo: 24, lon: 0, lat: 0 };
  const lejos = rayoCerca({ latest: null, complete: true, nearest: n, within: null }, NOW - 2 * 60_000, NOW)!;
  assert.equal(lejos.titulo, 'Rayo más cercano: 95 km');
  assert.equal(lejos.texto, 'Hace 26 min · Ninguno a menos de 16 km en 30 min');
  assert.equal(lejos.cerca, false);
  const cerca = rayoCerca({ latest: null, complete: true, nearest: { ...n, km: 4 }, within: { km: 4, n: 7, lastMin: 3 } }, NOW, NOW)!;
  assert.ok(cerca.cerca && cerca.texto.includes('7 a menos de 16 km'));
  assert.equal(rayoCerca({ latest: null, complete: true, nearest: null, within: null }, NOW, NOW)!.titulo, 'Sin rayos cerca');
  // Con huecos en los datos no se dice que no hay.
  assert.equal(rayoCerca({ latest: null, complete: false, nearest: null, within: null }, NOW, NOW), null);
});

test('cuentas de la estación: rocío, presión a nivel del mar y Beaufort', () => {
  // Ida y vuelta con la cuenta de la humedad.
  assert.equal(humedadDe(26.2, rocioDe(26.2, 81)), 81);
  assert.ok(Math.abs(rocioDe(20, 100) - 20) < 1e-9);
  const e = { temp: 20, presion: 960, presionEn: 'est', alt: 470 } as never;
  assert.ok(Math.abs(presionMar(e)! - 1014) < 2);
  assert.equal(presionMar({ ...(e as object), alt: 2000 } as never), null);
  assert.equal(presionMar({ ...(e as object), presionEn: null } as never), null);
  assert.deepEqual([0, 1, 13, 40, 95, 130].map((v) => beaufort(v).f), [0, 1, 3, 6, 10, 12]);
});

test('lo que la estación no informa se completa con el modelo y se dice; lo medido no se toca', () => {
  const m = { nombre: 'ECMWF', run: '', temp: 25, hum: 60, presion: 1009.4, viento: 12, dir: 90, rafaga: 30, mm: 1.5, horas: 3, nubes: 90 };
  const e = { ...SIN_ESTACION, id: 'X', nombre: 'Prueba', km: 5, t: new Date(0).toISOString(), temp: 24, viento: 40 };
  const h = ahoraDatos(e, m, null, null, 0);
  assert.match(h, /40 km\/h/);
  assert.doesNotMatch(h, /12 km\/h/);
  assert.match(h, /1009 hPa<\/b><span>según modelo/);
  assert.match(h, /no lo informa la estación/);
  assert.match(estacionHtml(e, m, null, 0), /Lo que esa estación no informa/);
  // Sin modelo: nada inventado.
  assert.doesNotMatch(ahoraDatos(e, null, null, null, 0), /modelo|Humedad/);
});

test('consejo del modo escritorio: solo en un navegador de celu sin ese modo', async () => {
  const { conviene } = await import('../../src/ui/escritorio.ts');
  const andr = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
  assert.equal(conviene(andr, false), true);
  assert.equal(conviene(andr, true), false);
  assert.equal(conviene('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', false), true);
  // Con el modo escritorio prendido, o en la compu.
  assert.equal(conviene('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', false), false);
});
