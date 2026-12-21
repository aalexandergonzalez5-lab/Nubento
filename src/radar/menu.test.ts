import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS } from '../../server/providers/webmet/productos.ts';
import { CAPAS, CATEGORIAS, FRASE } from './menu.ts';
import { DEFAULT_OPTIONS } from './options.ts';

test('menú del radar: cada producto tiene su frase y cada botón de capa corresponde a una opción que existe', () => {
  for (const p of PRODUCTS) assert.ok(FRASE[p.id], `falta la frase de ${p.id}`);
  for (const x of Object.values(CAPAS).flat()) assert.ok(x.q === 'alertas' || /^(estilo|split):/.test(x.q) || x.q in DEFAULT_OPTIONS, x.q);
  // Todas las capas que se prenden tienen su botón: nada queda escondido.
  const qs = Object.values(CAPAS).flat().map((x) => x.q);
  for (const k of ['lluviaSat', 'capeSat', 'rayos', 'rayosDensidad', 'megarrayos', 'tormentasSat', 'nowcast', 'topes', 'coverage']) assert.ok(qs.includes(k), k);
  assert.equal(CATEGORIAS.length, 5);
});
