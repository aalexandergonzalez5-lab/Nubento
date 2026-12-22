import assert from 'node:assert/strict';
import test from 'node:test';
import { actividad, cotidiano } from '../../src/asistente/cotidiano.ts';
import { entender } from '../../src/asistente/entender.ts';
import type { EntradaExperto } from '../../src/asistente/experto.ts';
import type { ModelDay } from '../../shared/modelos.ts';
import type { WarningFeature } from '../../shared/warnings.ts';

// Martes 22 de diciembre de 2026, 10 h de Argentina.
const NOW = Date.parse('2026-12-22T13:00:00Z');
type P = { mm: number; t: number };
const dia = (date: string, o: Partial<ModelDay> = {}): ModelDay => ({ date, steps: 8, cape: 0, ship: 0, shear: 5, shear01: 2, lr75: 6, pwat: 20, shearStorm: null, windex: null, tmax: 29, tmin: 18, peakHour: null, gust: 5, precip: 0, partes: null, fzl: 4000, ...o });
const partes = (...ps: [number, number][]): P[] => ps.map(([mm, t]) => ({ mm, t }));
const SECO = partes([0, 18], [0, 24], [0, 28], [0, 22]);
const base = [dia('2026-12-22', { partes: SECO }), dia('2026-12-23', { partes: SECO }), dia('2026-12-24'), dia('2026-12-25'), dia('2026-12-26'), dia('2026-12-27')];
const E = (cambios: Record<string, Partial<ModelDay>> = {}, o: Partial<EntradaExperto> = {}): EntradaExperto => {
  const days = base.map((d) => ({ ...d, ...cambios[d.date] }));
  return { now: NOW, p: { lat: -34.6, lon: -58.4 }, inicio: { estacion: null, tormentas: { hora: '', lista: [] }, rayos: { complete: true, within: 0, nearest: null } }, avisos: [], modelos: { models: ['a', 'b', 'c'].map((id) => ({ id, name: id, run: null, capeKind: 'MU', days, error: null })) }, tormentas: null, rios: null, astro: null, dia: true, ...o } as unknown as EntradaExperto;
};
const pregunta = (q: string, e = E()) => {
  const x = entender(q, NOW);
  const id = actividad(x.n, x.temas);
  assert.ok(id, `no entiende: ${q}`);
  return cotidiano(id, x, e);
};
const LLUVIA = { precip: 12, partes: partes([0, 18], [3, 22], [5, 24], [4, 20]) };

test('reconoce lo que pregunta la gente', () => {
  const casos: Record<string, string> = {
    '¿Hoy se come asado?': 'asado', '¿Pinta para pileta?': 'pileta', '¿Lavo el auto?': 'lavar', '¿Llevo campera?': 'abrigo', '¿Llevo paraguas?': 'paraguas', '¿Salgo a correr?': 'correr',
    '¿Saco al perro?': 'perro', '¿Riego las plantas?': 'regar', '¿Duermo con la ventana abierta?': 'ventana', '¿Entro la ropa?': 'entrar', '¿Cuándo para de llover?': 'para', '¿Guardo el auto por el granizo?': 'guardar', '¿Se juega el partido?': 'partido', '¿Hace frío?': 'hacefrio',
  };
  for (const [q, id] of Object.entries(casos)) {
    const x = entender(q, NOW);
    assert.equal(actividad(x.n, x.temas), id, q);
  }
  const x = entender('¿Llueve en la plaza?', NOW);
  assert.equal(actividad(x.n, x.temas), null, 'si pregunta por la lluvia, se contesta la lluvia');
});

test('asado: día lindo, sí; día de lluvia, no; si llueve solo una parte, dice cuál conviene', () => {
  assert.match(pregunta('¿Hoy se come asado?').titulo, /^Sí, hoy se come asado/);
  assert.match(pregunta('¿Hoy se come asado?', E({ '2026-12-22': LLUVIA })).titulo, /bajo techo/);
  const r = pregunta('¿Hoy se come asado?', E({ '2026-12-22': { precip: 6, partes: partes([0, 18], [0, 24], [0, 28], [6, 20]) } }));
  assert.match(r.titulo, /mejor al mediodía/);
  assert.match(r.texto!, /noche/);
});

test('con alerta naranja no recomienda ningún plan, aunque los modelos den seco', () => {
  const c = [[-59, -35], [-58, -35], [-58, -34], [-59, -34], [-59, -35]];
  const al = (level: string) => ({ type: 'Feature', id: 1, geometry: { type: 'Polygon', coordinates: [c] }, properties: { kind: 'alert', level, event: 'Tormentas', onset: '2026-12-22T12:00:00Z', expires: '2026-12-23T03:00:00Z' } }) as unknown as WarningFeature;
  const r = pregunta('¿Hoy se come asado?', E({}, { avisos: [al('naranja')] }));
  assert.doesNotMatch(r.titulo, /^Sí/);
  assert.match(JSON.stringify(r), /alerta naranja/);
  assert.doesNotMatch(pregunta('¿Salgo a correr hoy?', E({}, { avisos: [al('amarillo')] })).titulo, /^Sí/);
  assert.match(pregunta('¿Mañana se come asado?', E({}, { avisos: [al('naranja')] })).titulo, /^Sí/, 'la de hoy no cuenta para mañana');
});

test('lavar el auto mira también el día siguiente', () => {
  assert.match(pregunta('¿Lavo el auto?').titulo, /^Sí/);
  assert.match(pregunta('¿Lavo el auto?', E({ '2026-12-23': LLUVIA })).titulo, /^No/);
});

test('varios días: dice cuál conviene', () => {
  const r = pregunta('¿Hago asado el finde?', E({ '2026-12-26': { precip: 15 } }));
  assert.equal(r.titulo, 'Mejor el domingo 27');
  assert.equal(r.puntos!.length, 3);
});

test('lo que Nubento no sabe, lo dice', () => {
  assert.match(pregunta('¿Hay mosquitos?').titulo, /no tengo datos/);
  assert.match(pregunta('¿Se corta la luz?').titulo, /no lo puedo saber/);
  assert.match(pregunta('¿Hoy se come asado?', E({}, { modelos: null })).titulo, /falta el pronóstico/);
  const r = pregunta('¿Hoy se come asado?', E({}, { avisos: null }));
  assert.match(r.titulo, /me faltan datos/);
  assert.match(JSON.stringify(r.puntos), /avisos oficiales/, 'si faltan los avisos, se aclara');
});

test('fechas con nombre', () => {
  assert.deepEqual(entender('¿Cómo va a estar en Navidad?', NOW).fechas, ['2026-12-25']);
  assert.deepEqual(entender('¿Llueve en nochebuena?', NOW).fechas, ['2026-12-24']);
  assert.deepEqual(entender('¿Llueve en año nuevo?', NOW).fechas, ['2027-01-01']);
});
