import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aGeo, borrar, leer, type Punto, type Trazo } from './logica.ts';
import { adentro, centro, desde, durTxt, gradosDe, km, km2, medida, movimiento, pasoDe, proyeccion, vuelta } from './medir.ts';

const BA: Punto = [-58.3816, -34.6037], CBA: Punto = [-64.1888, -31.4201], T = Date.parse('2026-12-24T21:00:00Z');
const z = (k: Trazo['k'], p: Punto[], mas: Partial<Trazo> = {}): Trazo => ({ k, p, color: '#facc15', g: 5, ...mas });
const cerca = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} no es ${b}`);

test('medir: distancia, rumbo y el lugar a tantos km', () => {
  cerca(km(BA, CBA), 646, 3);
  cerca(gradosDe([-60, -30], [-60, -29]), 0, 1e-9);
  cerca(gradosDe([-60, -30], [-61, -30]), 270, 1e-9);
  for (const g of [0, 45, 200, 310]) {
    const p = desde(BA, g, 150);
    cerca(km(BA, p), 150, 1e-6);
    cerca(gradosDe(BA, p), g, 1.2);
  }
});

test('medir: superficie, adentro y dónde va el cartel', () => {
  // Un grado por un grado en el ecuador, y un círculo de 100 km.
  cerca(km2([[0, -0.5], [1, -0.5], [1, 0.5], [0, 0.5]]), 12_364, 5);
  cerca(km2(vuelta(BA, 100)), Math.PI * 100 ** 2, 60);
  const u: Punto[] = [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10]];
  assert.deepEqual([adentro(u, 1, 5), adentro(u, 5, 5)], [true, false]);
  assert.deepEqual(centro(u), [0, 0]);
  const c = centro([[0, 0], [2, 0], [2, 2], [0, 2]]);
  cerca(c[0], 1, 1e-9); cerca(c[1], 1, 0.001);
});

test('medir: la velocidad da igual en qué orden se toque, y las horas van para adelante', () => {
  const b = desde(CBA, 90, 30), ida = z('veloc', [CBA, b], { h: [T, T + 40 * 60_000] }), vuelve = z('veloc', [b, CBA], { h: [T + 40 * 60_000, T] });
  for (const x of [ida, vuelve]) {
    const m = movimiento(x);
    cerca(m.kmh, 45, 0.01);
    assert.match(medida(x).largo, /^45 km\/h hacia el este, medido en 40 min/);
    const p = proyeccion(x);
    assert.equal(p.length, 3);
    cerca(km(b, p[1]!.p), 45, 0.01);
    assert.ok(p[2]!.p[0] > p[0]!.p[0]);
  }
  assert.equal(medida(z('veloc', [CBA, CBA], { h: [T, T + 1_200_000] })).corto, 'Casi quieta');
});

test('medir: carteles', () => {
  assert.equal(medida(z('regla', [BA, CBA])).corto, `${Math.round(km(BA, CBA))} km al noroeste`);
  assert.match(medida(z('regla', [BA, CBA, BA])).largo, /en 2 tramos/);
  const ll = medida(z('llega', [CBA, desde(CBA, 0, 60)], { v: 40, h: [T] }));
  assert.match(ll.largo, /^60 km: tardaría 1 h 30 min si viene derecho/);
  assert.equal(ll.corto, '60 km · 19:30');
  assert.match(medida(z('trueno', [BA], { v: 3.4 })).largo, /3,4 km.*bajo techo/);
  assert.deepEqual([durTxt(0.2), durTxt(59.6), durTxt(125)], ['1 min', '1 h', '2 h 5 min']);
  assert.deepEqual([pasoDe(3), pasoDe(400), pasoDe(9000)], [1, 50, 500]);
});

test('medir: todo se dibuja, se borra por la línea y sobrevive a recargar', () => {
  const zs = [z('regla', [BA, CBA]), z('area', [[-62, -34], [-60, -34], [-60, -33]]), z('radio', [BA, desde(BA, 90, 50)]), z('anillos', [CBA], { v: 50 }), z('veloc', [CBA, desde(CBA, 90, 30)], { h: [T, T + 2_400_000] }), z('llega', [CBA, BA], { v: 40, h: [T] }), z('trueno', [BA], { v: 3 })];
  for (const x of zs) {
    const g = JSON.stringify(aGeo([x]));
    assert.match(g, /"q":"dato"/, x.k);
    assert.doesNotMatch(g, /null|NaN/, x.k);
  }
  assert.deepEqual(leer(JSON.stringify(zs)), zs);
  assert.deepEqual(leer(JSON.stringify([z('anillos', [CBA]), z('llega', [CBA, BA], { v: 0, h: [T] }), z('veloc', [CBA, BA], { h: [T, T] }), z('trueno', [BA])])), []);
  // El segundo anillo se toca; entre dos anillos, no.
  const an = [zs[3]!], en = (d: number) => { const p = desde(CBA, 90, d); return borrar(an, p, p, 0.00005).length; };
  assert.deepEqual([en(100), en(75)], [0, 1]);
});
