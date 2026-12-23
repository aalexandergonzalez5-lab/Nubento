import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPAS, CATEGORIAS } from './menu.ts';
import { DEFAULT_OPTIONS } from './options.ts';

test('menú del mapa: cada botón corresponde a algo que existe y nada queda escondido', () => {
  const qs = CATEGORIAS.flatMap((c) => CAPAS[c.id]).map((x) => x.q);
  for (const q of qs) assert.ok(q === 'alertas' || /^(estilo:(foto|color|combo|vapor)|split:[24]|lluvia:(ahora|1|3|24)|peligro:(granizo|rafagas|supercelda|tornado|altura))$/.test(q) || q in DEFAULT_OPTIONS, q);
  for (const k of ['lluvia:ahora', 'estilo:color', 'estilo:combo', 'estilo:foto', 'capeSat', 'rayos', 'rayosDensidad', 'megarrayos', 'tormentasSat', 'nowcast', 'sinoptica', 'sinIsobaras', 'sinChorro']) assert.ok(qs.includes(k), k);
  assert.equal(new Set(qs).size, qs.length);
});
