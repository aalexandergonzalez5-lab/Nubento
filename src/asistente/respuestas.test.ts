import test from 'node:test';
import assert from 'node:assert/strict';
import { PREGUNTAS, animoDe, porPotencial, responder, type Entrada } from './respuestas.ts';
import type { ModelDay, ModelsPointResponse } from '../../shared/modelos.ts';
import type { InicioResponse, TormentaCerca } from '../../shared/inicio.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';

const now = Date.parse('2026-12-22T15:00:00Z');
const dia = (x: Partial<ModelDay> = {}): ModelDay => ({ date: '2026-12-22', steps: 8, cape: 0, ship: 0, shear: 5, shear01: 2, lr75: 6, pwat: 20, shearStorm: null, windex: null, tmax: 29, tmin: 17, peakHour: null, gust: 5, precip: 0, fzl: 4000, ...x });
const modelos = (...ds: ModelDay[]): ModelsPointResponse => ({ lon: 0, lat: 0, generatedAt: '', models: ds.map((d, i) => ({ id: (['ecmwf', 'gfs', 'icon'] as const)[i], name: '', run: null, capeKind: 'MU', days: [d], error: null })) });
const est = (x = {}) => ({ id: 'a', red: 'SMN', nombre: 'Prueba', lon: 0, lat: 0, t: '', temp: 22, st: null, hum: 50, viento: 10, rafaga: null, cielo: 'Despejado', km: 5, hacia: 0, ...x });
const inicio = (e: object = {}, lista: Partial<TormentaCerca>[] = []) => ({ estacion: est(e), tormentas: { hora: '', lista }, rayos: { within: null, nearest: null, complete: true } }) as unknown as InicioResponse;
const base: Entrada = { now, p: { lon: -58.4, lat: -34.6 }, inicio: inicio(), avisos: [], modelos: modelos(dia(), dia(), dia()), tormentas: null, dia: true };

test('Nubi: sin datos no afirma nada', () => {
  for (const id of ['lluvia', 'ropa', 'ponerme', 'severo'] as const) assert.match(responder(id, { ...base, inicio: null, modelos: null }).titulo, /faltan datos/);
  assert.equal(responder('potencial', base).fuente, '');
  for (const q of PREGUNTAS) assert.ok(responder(q.id, base).titulo);
});

test('Nubi: colgar la ropa', () => {
  assert.match(responder('ropa', base).titulo, /Dale, colgala/);
  const llueve = dia({ precip: 12 });
  assert.match(responder('ropa', { ...base, modelos: modelos(llueve, llueve, dia()) }).titulo, /Mejor no/);
  assert.match(responder('ropa', { ...base, modelos: modelos(llueve, dia(), dia()) }).titulo, /mirá el cielo/);
  assert.match(responder('ropa', { ...base, inicio: inicio({ hum: 95 }) }).titulo, /no va a secar/);
  assert.match(responder('ropa', { ...base, inicio: inicio({}, [{ eta: 40, km: 30, clase: 0 }]) }).titulo, /adentro/);
  assert.match(responder('ropa', { ...base, inicio: inicio({ cielo: 'Lluvia débil' }) }).titulo, /adentro/);
});

test('Nubi: sin satélite o sin rayos lo dice', () => {
  const sin = { ...inicio(), tormentas: null } as InicioResponse;
  assert.match(responder('ropa', { ...base, inicio: sin }).titulo, /me faltan datos/);
  for (const id of ['tormenta', 'lluvia', 'ropa'] as const) {
    assert.match(responder(id, { ...base, inicio: sin }).puntos!.join(' '), /falta el satélite/);
    assert.doesNotMatch((responder(id, base).puntos ?? []).join(' '), /Ojo: ahora/);
  }
});

test('Nubi: qué ponerse según lo que se siente', () => {
  assert.match(responder('ponerme', base).titulo, /buzo a mano/);
  assert.match(responder('ponerme', { ...base, inicio: inicio({ st: 34 }) }).titulo, /liviana y clara/);
  assert.match(responder('ponerme', { ...base, inicio: inicio({ temp: 2 }) }).titulo, /Mucho abrigo/);
});

test('Nubi: parámetros severos con los umbrales del SPC', () => {
  const d = dia({ cape: 2800, shear: 25, shear01: 9, ship: 1.4, shearStorm: 25, precip: 10, windex: 40, peakHour: 18 });
  const r = responder('severo', { ...base, modelos: modelos(d, d, d) });
  const t = r.puntos!.join(' ');
  assert.match(r.titulo, /Ambiente para tormentas severas hoy/);
  assert.match(t, /inestabilidad fuerte/);
  assert.match(t, /49 nudos: alcanza para superceldas/);
  assert.match(t, /supera los 15/);
  assert.match(t, /favorable para granizo/);
});

test('Nubi: potencial, por señales y después rayos; nunca manda a ir', () => {
  const s = (id: number, signals: string[], perMin: number, x = {}) => ({ id, lon: -58, lat: -35, signals, perMin, flashes10: perMin * 10, place: `L${id}`, motion: null, big: false, ...x }) as unknown as SatStorm;
  const xs = [s(1, [], 90), s(2, ['ot'], 10), s(3, ['ot', 'uv'], 5), s(4, ['ot'], 0)];
  assert.deepEqual(porPotencial(xs).map((x) => x.id), [3, 2, 1]);
  const r = responder('potencial', { ...base, tormentas: { generatedAt: '', frame: 'x', time: new Date(now - 600_000).toISOString(), flashesFrom: null, storms: xs, reason: null } });
  assert.match(r.titulo, /L3/);
  assert.match(r.texto!, /no para ir hacia ella/);
  assert.match(r.fuente, /hace 10 min/);
});

test('Nubi: la cara según la situación', () => {
  assert.equal(animoDe('rojo', false), 'alerta');
  assert.equal(animoDe('calmo', false), 'noche');
  assert.equal(animoDe('calmo', true), 'hola');
  assert.equal(animoDe(null, true), 'pensar');
});
