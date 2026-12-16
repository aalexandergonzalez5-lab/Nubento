import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeAt, zoneLabel, zonesFor } from '../geo/zonas.ts';

const box = (w: number, s: number, e: number, n: number) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];

test('punto → departamento (datos IGN)', () => {
  assert.deepEqual(placeAt(-59.13, -37.32), { nombre: 'Tandil', provincia: 'Buenos Aires' });
  assert.deepEqual(placeAt(-58.44, -34.6), { nombre: 'Ciudad de Buenos Aires', provincia: 'Ciudad Autónoma de Buenos Aires' });
  assert.equal(placeAt(-56, -38), null); // mar
});

test('polígono dentro de un departamento', () => {
  const z = zonesFor([box(-59.3, -37.45, -59.0, -37.2)]);
  assert.equal(z[0].nombre, 'Tandil');
  assert.equal(zoneLabel(z), 'Tandil, Buenos Aires');
});

test('CABA: las comunas se agrupan en una sola zona', () => {
  const z = zonesFor([box(-58.5, -34.68, -58.38, -34.56)]);
  assert.equal(z.filter((x) => x.nombre === 'Ciudad de Buenos Aires').length, 1);
});

test('etiquetas', () => {
  const a = { id: '1', nombre: 'A', provincia: 'P', share: 0.5 };
  const b = { id: '2', nombre: 'B', provincia: 'P', share: 0.3 };
  const c = { id: '3', nombre: 'C', provincia: 'Q', share: 0.2 };
  assert.equal(zoneLabel([a, b]), 'A y B, P');
  assert.equal(zoneLabel([a, b, c]), 'A (P), B (P) y C (Q)');
  assert.equal(zoneLabel([a, b, { ...a, id: '4', nombre: 'D' }, { ...a, id: '5', nombre: 'E' }]), 'A, B, D y 1 más, P');
});
