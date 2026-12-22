import test from 'node:test';
import assert from 'node:assert/strict';
import { entender } from './entender.ts';
import { contestar, type EntradaExperto } from './experto.ts';
import { GLOSARIO, definiciones, explicar } from './glosario.ts';
import { lugarDe } from '../../server/geo/lugar.ts';
import type { ModelDay, ModelsPointResponse } from '../../shared/modelos.ts';

// Martes 22/12/2026, 12 h.
const now = Date.parse('2026-12-22T15:00:00Z');
const E = (q: string) => entender(q, now, lugarDe);

test('entiende el día', () => {
  const f = (q: string) => E(q).fechas.map((x) => Number(x.slice(8)));
  assert.deepEqual(f('¿Va a llover el sábado?'), [26]);
  assert.deepEqual(f('lluvia el finde'), [26, 27]);
  assert.deepEqual(f('¿llueve pasado mañana?'), [24]);
  assert.deepEqual(f('viento el 25'), [25]);
  assert.deepEqual(f('tormentas en los próximos 2 días'), [22, 23, 24]);
  assert.deepEqual(f('¿llueve hoy o mañana?'), [22, 23]);
  assert.deepEqual(f('¿va a llover?'), []);
  const m = E('¿llueve mañana a la mañana?');
  assert.deepEqual([m.fechas, m.parte], [['2026-12-23'], 'manana']);
  assert.equal(E('¿qué día llueve?').cual, true);
  assert.equal(E('¿llovió mucho ayer?').pasado, true);
  // A la noche en Argentina ya es otro día en UTC.
  assert.deepEqual(entender('lluvia mañana', Date.parse('2026-12-23T01:00:00Z')).fechas, ['2026-12-23']);
});

test('entiende el lugar sin confundirlo', () => {
  const l = (q: string) => E(q).lugar?.nombre;
  assert.equal(l('lluvia en Rosario'), 'Rosario');
  assert.equal(l('clima bariloche mañana'), 'San Carlos de Bariloche');
  assert.equal(l('¿llueve en Montevideo?'), 'Montevideo');
  assert.equal(l('tiempo en asunción'), 'Asunción');
  assert.equal(l('viento en Buenos Aires'), 'Buenos Aires');
  assert.equal(l('¿caerá granizo en el campo?'), undefined);
  const rc = E('¿va a llover en Río Cuarto?');
  assert.deepEqual([rc.lugar?.nombre, rc.temas], ['Río Cuarto', ['lluvia']], 'Río Cuarto no es un río');
  assert.deepEqual(E('¿cómo está el río en Tigre?').temas, ['rio']);
  assert.equal(E('va a llover en Springfield').sinLugar, 'Springfield');
  assert.equal(E('va a llover en casa').sinLugar, null);
});

test('entiende el tema', () => {
  const t = (q: string) => E(q).temas[0];
  assert.equal(t('¿va a caer piedra?'), 'granizo');
  assert.equal(t('¿llueve para el asado del domingo?'), 'lluvia');
  assert.equal(t('¿puedo hacer un asado?'), 'plan');
  assert.equal(t('¿cuelgo la ropa mañana?'), 'ropa');
  assert.equal(t('¿cómo está el tráfico en la ruta 9?'), 'ruta');
  assert.equal(t('tormenta solar'), undefined);
  assert.equal(t('¿quién ganó el partido ayer?'), undefined);
  for (const q of ['¿qué es el CAPE?', '¿cómo se forma el granizo?', 'diferencia entre ACP y alerta', 'explicame la cortante']) assert.equal(E(q).concepto, true, q);
  assert.equal(E('¿cómo está el tiempo?').concepto, false);
});

const dia = (date: string, x: Partial<ModelDay> = {}): ModelDay => ({ date, steps: 8, cape: 0, ship: 0, shear: 5, shear01: 2, lr75: 6, pwat: 20, shearStorm: null, windex: null, tmax: 29, tmin: 17, peakHour: null, gust: 5, precip: 0, fzl: 4000, ...x });
const LEJOS = { ship: null, shear: null, shear01: null, lr75: null, pwat: null, fzl: null };
const modelos = (...days: ModelDay[]): ModelsPointResponse => ({ lon: 0, lat: 0, generatedAt: '', models: (['ecmwf', 'gfs', 'icon'] as const).map((id) => ({ id, name: '', run: null, capeKind: 'MU', days, error: null })) });
const base: EntradaExperto = { now, p: { lat: -34.6, lon: -58.4 }, inicio: null, avisos: [], tormentas: null, dia: true, rios: null, astro: null, modelos: modelos(dia('2026-12-22'), dia('2026-12-23', { precip: 14 }), dia('2026-12-26', { precip: 20, cape: 1500, ...LEJOS })) };
const R = (q: string, e: Partial<EntradaExperto> = {}) => contestar(E(q), { ...base, ...e });

test('contesta el día que le piden y muestra qué entendió', () => {
  const r = R('¿llueve mañana en Rosario?');
  assert.equal(r.titulo, 'Mañana: probabilidad alta de lluvia, unos 14 mm');
  assert.equal(r.entendi, 'Lluvia · mañana · Rosario');
  assert.match(R('¿cuándo llueve?').titulo, /Lo más probable: mañana/);
  assert.match(R('¿llueve mañana a la noche?').puntos!.join(' '), /día entero/);
  assert.match(R('¿va a llover el 30?').titulo, /no llego/);
  assert.match(R('¿cuándo va a hacer calor?', { modelos: modelos(dia('2026-12-22'), dia('2026-12-23', { tmax: 36 }), dia('2026-12-24')) }).titulo, /^Mañana: entre 17° y 36°/);
  const rayo = { rayos: { complete: true, within: { km: 1, minAgo: 2 }, nearest: { km: 1, minAgo: 2 } }, tormentas: { hora: '', lista: [] }, estacion: null } as never;
  assert.match(R('pronóstico de la semana', { inicio: rayo }).puntos![0], /^Ahora: .*bajo techo/, 'el peligro de ahora va primero');
  assert.match(R('¿llueve mañana?', { modelos: null }).titulo, /falta el pronóstico/);
});

test('lejos no inventa: ni «granizo muy baja» ni superceldas', () => {
  const r = R('¿hay riesgo de granizo el sábado?');
  assert.match(r.titulo, /pronto para saberlo/);
  assert.match(r.puntos!.join(' '), /próximos 3 días/);
  assert.match(R('¿tormenta el sábado?').titulo, /tormentas posibles/);
  assert.match(R('¿llueve el sábado?').puntos!.join(' '), /puede cambiar/);
});

test('la ruta nunca es «segura» y el tornado no se predice', () => {
  assert.match(R('¿la ruta 9 está cortada?').texto!, /no puedo decirte si un camino es seguro/);
  assert.match(R('¿va a haber tornados mañana?').puntos!.join(' '), /Nadie puede decir/);
  assert.match(R('¿hay sudestada?', { rios: [] }).puntos!.join(' '), /no la pronostico/);
});

test('glosario: alias únicos, largo parejo y lo más largo gana', () => {
  const a = GLOSARIO.flatMap((t) => t.a);
  assert.equal(new Set(a).size, a.length);
  for (const t of GLOSARIO) assert.ok(t.d.length > 80 && t.d.length < 420, t.t);
  assert.deepEqual(definiciones('¿qué diferencia hay entre ACP y alerta?').map((t) => t.t), ['ACP', 'Alerta amarilla, naranja y roja']);
  assert.deepEqual(definiciones('¿qué es una tormenta severa?').map((t) => t.t), ['Tormenta severa']);
  assert.match(explicar(definiciones('qué es el cape'), [dia('2026-12-22', { cape: 1200 })]).puntos.join(' '), /1\.200 J\/kg/);
});
