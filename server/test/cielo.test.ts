import assert from 'node:assert/strict';
import { test } from 'node:test';
import { altCode, tauCode } from '../../shared/nubes.ts';
import { ejesCelu } from '../../shared/cielo-nubes.ts';
import { Brujula, ejesQ, giroEntre } from '../../src/tresd/brujula.ts';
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

test('brújula: el giróscopo queda apuntando al norte aunque la brújula tiemble', () => {
  const b = new Brujula(0), dif = (a: number, c: number) => Math.abs(((a - c + 540) % 360) - 180);
  assert.equal(b.mira(0), null);
  // Mirando al este y 20 grados para arriba; el giróscopo arrancó corrido 77 grados.
  const alpha = 270, beta = 110;
  let t = 0, antes = 0, salto = 0;
  for (let k = 0; k < 200; k++) {
    t += 20;
    b.absoluto(ejesCelu(alpha + 8 * Math.sin(k * 2.3), beta, 0), t);
    b.relativo({ alpha: (alpha + 77) % 360, beta, gamma: 0 }, 0, t);
    const m = b.mira(t)!;
    if (k > 100) salto = Math.max(salto, dif(m.az, antes));
    antes = m.az;
  }
  const m = b.mira(t)!;
  assert.equal(b.estado(t), 'bien');
  assert.ok(dif(m.az, 90) < 3 && Math.abs(m.alt - 20) < 0.5 && salto < 0.4, `${m.az} ${m.alt} ${salto}`);
  // Si los sensores dejan de mandar, no se inventa.
  assert.equal(b.mira(t + 5000), null);
});

test('brújula: iPhone, celular sin norte, solo acelerómetro y calibrar', () => {
  const dif = (a: number, c: number) => Math.abs(((a - c + 540) % 360) - 180), i = new Brujula(0);
  // Se levanta el iPhone de la mano al cielo, mirando al sur: el ángulo propio arranca en 33.
  for (let k = 0; k <= 60; k++) i.relativo({ alpha: (180 + 33) % 360, beta: 30 + k * 1.5, gamma: 0 }, 0, k * 16, 180, 10);
  assert.ok(dif(i.mira(960)!.az, 180) < 1.5, String(i.mira(960)!.az));
  const r = new Brujula(-10);
  r.relativo({ alpha: 0, beta: 90, gamma: 0 }, 0, 10);
  assert.equal(r.estado(10), 'sinNorte');
  r.ajuste = 45;
  assert.ok(dif(r.mira(10)!.az, 45) < 0.01);
  const g = new Brujula(0);
  g.gravedad([0, 9.8 * Math.cos(0.35), -9.8 * Math.sin(0.35)], 0, 10);
  assert.equal(g.estado(10), 'inclinacion');
  assert.ok(Math.abs(g.mira(10)!.alt - 20.05) < 0.1 && Math.abs(g.mira(10)!.giro) < 0.01);
});

test('brújula: el sensor nuevo de Android y los ángulos de siempre dicen lo mismo', () => {
  const R = Math.PI / 180, por = (p: number[], q: number[]) => [p[3] * q[0] + p[0] * q[3] + p[1] * q[2] - p[2] * q[1], p[3] * q[1] - p[0] * q[2] + p[1] * q[3] + p[2] * q[0], p[3] * q[2] + p[0] * q[1] - p[1] * q[0] + p[2] * q[3], p[3] * q[3] - p[0] * q[0] - p[1] * q[1] - p[2] * q[2]];
  const eje = (k: number, g: number) => { const v = [0, 0, 0, Math.cos((g * R) / 2)]; v[k] = Math.sin((g * R) / 2); return v; };
  for (const [a, b, g, s] of [[30, 80, 10, 0], [200, 120, -25, 90], [310, 40, 60, 270]]) {
    const x = ejesQ(por(por(eje(2, a), eje(0, b)), eje(1, g)), s), y = ejesCelu(a, b, g, s);
    for (const k of ['adelante', 'arriba'] as const) for (let n = 0; n < 3; n++) assert.ok(Math.abs(x[k][n] - y[k][n]) < 1e-9);
    assert.ok(Math.abs(giroEntre(x, ejesCelu(a - 40, b, g, s)) - 40) < 1e-6);
  }
});
