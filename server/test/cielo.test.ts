import assert from 'node:assert/strict';
import { test } from 'node:test';
import { altCode, tauCode } from '../../shared/nubes.ts';
import { cieloAhora } from '../../src/inicio/numeros.ts';
import { cieloCapas, pasoDe } from '../../src/inicio/cielo.ts';
import type { InicioResponse } from '../../shared/inicio.ts';
import { cieloDe } from '../cielo.ts';
import { NUBES_GRID as G } from '../providers/goes/abi.ts';

const T = Date.UTC(2026, 11, 24, 15, 0), LON = -60, LAT = -34;
/** Un campo con nubes donde `f` devuelve [altura km, espesor]. */
const campo = (f: (lon: number, lat: number) => [number, number] | null) => {
  const alto = new Uint8Array(G.W * G.H), tau = new Uint8Array(G.W * G.H);
  for (let j = 0; j < G.H; j++) for (let i = 0; i < G.W; i++) {
    const v = f(G.w + (i + 0.5) * G.step, G.n - (j + 0.5) * G.step);
    if (v) (alto[j * G.W + i] = altCode(v[0] * 1000)), (tau[j * G.W + i] = tauCode(v[1]));
  }
  return { t: T, alto, tau };
};

test('cielo: despejado, cubierto y nubes finas que tapan menos', () => {
  const d = cieloDe(campo(() => null), [], LON, LAT, null, null, T)!;
  assert.deepEqual([d.cubierto, d.tipo, d.partes.length, d.luego], [0, null, 0, null]);
  const g = cieloDe(campo(() => [2, 30]), [], LON, LAT, null, 2, T)!;
  assert.deepEqual([g.cubierto, g.tipo, g.llueve, g.partes.length], [1, 'st', true, 16]);
  const c = cieloDe(campo(() => [10, 1]), [], LON, LAT, null, null, T)!;
  assert.equal(c.tipo, 'ci');
  assert.ok(c.cubierto === 0.7 && c.tapa < 0.2, 'el sol pasa');
  assert.equal(cieloDe(campo(() => null), [], LON, LAT, null, null, T + 3600_000), null, 'imagen vieja');
  assert.equal(cieloDe(campo(() => null), [], 0, 0, null, null, T), null, 'fuera del mapa');
});

test('cielo: lo que viene del oeste y para qué lado está cada nube', () => {
  // Nubes solo al oeste de 40 km, moviéndose al este a ~60 km/h.
  const c = cieloDe(campo((lon) => (lon < LON - 0.4 ? [5, 10] : null)), [], LON, LAT, [0.65 / 60, 0], null, T)!;
  assert.equal(c.cubierto, 0);
  assert.ok(c.luego!.cubierto > 0.9 && c.luego!.de === 270 && c.luego!.tipo === 'as', JSON.stringify(c.luego));
  assert.ok(c.partes.every((p) => p.az >= 180), 'ninguna al este');
  assert.equal(cieloDe(campo(() => null), [], LON, LAT, [0.0001, 0], null, T)!.luego, null, 'casi quietas');
});

test('cielo: manda la lluvia o la niebla que informa una estación cercana y reciente', () => {
  const cielo = cieloDe(campo(() => null), [], LON, LAT, null, null, T)!;
  const e = (x: object) => ({ estacion: { cielo: 'Neblina', km: 8, t: new Date(T).toISOString(), ...x }, modelo: { nubes: 90 }, cielo }) as unknown as InicioResponse;
  assert.equal(cieloAhora(e({}), T)!.txt, 'Neblina');
  for (const x of [{ km: 60 }, { t: new Date(T - 2 * 3600_000).toISOString() }, { cielo: 'Nublado' }]) assert.equal(cieloAhora(e(x), T)!.txt.split(',')[0], x.cielo ? 'Mayormente nublado' : 'Algo nublado');
  // Pesos: 0,4 estación (0,85) + 0,2 modelo (0,9); sin estación, 0,4 del modelo; con el modelo solo, lo suyo.
  assert.ok(Math.abs(cieloAhora(e({ cielo: 'Nublado' }), T)!.cubierto - 0.52) < 1e-9);
  assert.ok(Math.abs(cieloAhora(e({ cielo: null }), T)!.cubierto - 0.36) < 1e-9);
  const solo = cieloAhora({ ...e({ cielo: null }), cielo: null }, T)!;
  assert.deepEqual([solo.txt, solo.de], ['Nublado', 'Según modelo']);
});

test('cielo: la tormenta se dibuja solo del lado al que se mira', () => {
  const t = { km: 40, hacia: 200, eta: 30, rayosMin: 3 }, o = { w: 400, h: 220, alt: 50, astro: null, nubes: 0, cubierto: 0, tormenta: false, sat: null, mov: null, viento: 5, tormentas: [t] as never };
  assert.ok(cieloCapas({ ...o, lado: 'S' }).frente.includes('40 km · viene'));
  assert.ok(!cieloCapas({ ...o, lado: 'N' }).frente.includes('40 km'));
});

test('cielo: las nubes del dibujo van para donde van las de verdad', () => {
  const c = cieloDe(campo(() => [5, 10]), [], LON, LAT, [0.65 / 60, 0], null, T)!;
  assert.ok(c.mov!.hacia === 90 && Math.abs(c.mov!.kmh - 60) < 2, JSON.stringify(c.mov));
  assert.ok(pasoDe(c.mov, 'N') > 0, 'mirando al norte, el este queda a la derecha');
  assert.ok(pasoDe(c.mov, 'S') < 0, 'mirando al sur, a la izquierda');
  assert.ok(pasoDe({ kmh: 120, hacia: 90 }, 'N') > pasoDe({ kmh: 30, hacia: 90 }, 'N'));
  assert.equal(pasoDe(null, 'N'), 0);
  assert.equal(pasoDe({ kmh: 1, hacia: 90 }, 'N'), 0);
});
