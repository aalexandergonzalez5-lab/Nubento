import test from 'node:test';
import assert from 'node:assert/strict';
import { cerca, continuar, entender } from './entender.ts';
import { comparar, contestar, usaAhora, type EntradaExperto } from './experto.ts';
import { GLOSARIO, definiciones, explicar } from './glosario.ts';
import { lugarDe, parecida } from '../../server/geo/lugar.ts';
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
  assert.deepEqual([m.fechas, m.parte], [['2026-12-23'], 1]);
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
  assert.match(R('¿llueve mañana a la noche?').puntos!.join(' '), /día entero/, 'sin datos por parte, lo dice');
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
  const t = R('¿va a haber tornados mañana?');
  assert.match(t.titulo + t.texto, /No pronostico tornados.*Nadie puede decir/);
  assert.doesNotMatch(JSON.stringify(t), /favorable/i);
  assert.match(JSON.stringify(R('¿granizo o tornados mañana?')), /[Gg]ranizo.*No pronostico tornados/);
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

const partes = (...mm: number[]) => ({ partes: mm.map((x, i) => ({ mm: x, t: 15 + i * 3 })) });

test('por parte del día', () => {
  const m = modelos(dia('2026-12-22', { precip: 8, ...partes(0, 0, 1, 7) }), dia('2026-12-23', { precip: 9, ...partes(8, 1, 0, 0) }));
  assert.match(R('¿llueve mañana a la madrugada?', { modelos: m }).titulo, /^Mañana a la madrugada: probabilidad alta de lluvia, unos 8 mm/);
  assert.match(R('¿llueve esta noche?', { modelos: m }).titulo, /^Hoy a la noche: probabilidad alta/);
  assert.match(R('¿llueve hoy a la mañana?', { modelos: m }).titulo, /ya pasó/);
  assert.match(R('¿a qué hora llueve mañana?', { modelos: m }).puntos!.join(' '), /A la madrugada.*A la tarde.*hora justa/);
  assert.match(R('¿llueve mañana?', { modelos: m }).puntos!.join(' '), /sobre todo a la madrugada/);
  assert.equal(R('¿cuelgo la ropa mañana?', { modelos: m }).titulo, 'Mañana: mejor a la tarde');
  assert.equal(E('¿a las 20 llueve?').parte, 3);
  assert.equal(E('llueve a las 8').parte, 'hora');
  assert.deepEqual([E('¿llueve a la madrugada?').parte, E('¿llueve a la madrugada?').fechas], [0, ['2026-12-23']]);
});

test('errores de tipeo: corrige lo conocido y no toca lo demás', () => {
  const x = E('va a yover mañna en rosario');
  assert.deepEqual([x.temas, x.fechas, x.lugar?.nombre], [['lluvia'], ['2026-12-23'], 'Rosario']);
  assert.deepEqual(E('tormneta el sabdo').temas, ['tormenta']);
  assert.deepEqual(E('¿llueve para cosechar manzanas?').fechas, []);
  assert.ok(cerca('lluvia', 'llubia') && cerca('viento', 'vietno') && !cerca('viento', 'cuento'));
  assert.equal(parecida('Rosarrio'), 'Rosario');
  assert.equal(parecida('Springfield'), null);
});

test('sigue la charla y toma de antes solo lo que falta', () => {
  const uno = R('¿llueve mañana en Rosario?').ctx!;
  const s = (q: string) => { const x = continuar(E(q), uno); return [x.temas[0], x.fechas[0], x.lugar?.nombre]; };
  assert.deepEqual(s('¿y el domingo?'), ['lluvia', '2026-12-27', 'Rosario']);
  assert.deepEqual(s('¿y en Salta?'), ['lluvia', '2026-12-23', 'Salta']);
  assert.deepEqual(s('¿y el viento?'), ['viento', '2026-12-23', 'Rosario']);
  assert.deepEqual(s('¿va a llover?'), ['lluvia', undefined, undefined], 'una pregunta nueva empieza de cero');
  assert.deepEqual(continuar(E('¿y mañana?'), undefined).temas, ['tiempo']);
  assert.deepEqual(continuar(E('qué dan mañana en la tele'), undefined).temas, []);
});

test('dos lugares, y cuándo hace falta mirar el satélite', () => {
  const x = E('¿llueve en Rosario o en Salta mañana?');
  assert.deepEqual([x.lugar?.nombre, x.lugar2?.nombre], ['Rosario', 'Salta']);
  const r = comparar(x, base, { ...base, modelos: modelos(dia('2026-12-23')) });
  assert.deepEqual(r.puntos, ['Rosario: probabilidad alta de lluvia, unos 14 mm.', 'Salta: probabilidad muy baja de lluvia.']);
  assert.equal(usaAhora(x, now), false);
  for (const q of ['¿llueve?', '¿hay rayos cerca?', '¿cuándo llueve?', '¿llueve hoy o mañana?']) assert.equal(usaAhora(E(q), now), true, q);
});

test('astronomía: va a la enciclopedia; el cielo de hoy, la fase de la luna y la hora del sol no', () => {
  for (const q of ['¿Qué es un eclipse solar?', '¿Por qué la luna cambia de forma?', '¿Cuántas lunas tiene Saturno?', '¿Qué es una tormenta solar?', '¿A qué distancia está el sol?', '¿Cuándo es la próxima lluvia de meteoros?', '¿Hace frío en Marte?'])
    assert.deepEqual([E(q).concepto, E(q).ajena, E(q).temas.length], [true, true, 0], q);
  assert.deepEqual(E('¿qué luna hay hoy?').temas, ['luna']);
  assert.deepEqual(E('¿a qué hora sale el sol?').temas, ['sol']);
  for (const q of ['¿va a estar nublado para el eclipse?', '¿por qué no hay sol?', '¿llueve el martes?', '¿Qué es el CAPE?']) assert.equal(E(q).ajena, false, q);
});
