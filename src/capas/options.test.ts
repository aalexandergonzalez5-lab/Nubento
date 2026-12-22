import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OPTIONS, guardable, limpiar } from './options.ts';

test('de lo guardado vuelve la configuración, y lo que no vale queda en su valor inicial', () => {
  const o = limpiar({ product: 'vrad', rayosTiempo: 'radar', rayosMin: 30, opacity: 0.05, splitVistas: ['vrad', 'foto'], range: 'largo', palettes: { z: 'ncei', rr: 'nb-viridis-rr' } });
  assert.equal(o.rayosMin, 30);
  assert.equal(o.rayosTiempo, 'mapa');
  assert.equal(o.opacity, 0.2);
  assert.deepEqual(o.splitVistas, ['combo', 'foto', 'vapor']);
  assert.equal(o.palettes.rr, 'nb-viridis-rr');
  assert.ok(!('range' in o) && !('product' in o));
  assert.deepEqual(limpiar(null), DEFAULT_OPTIONS);
});

test('lo que se prendió en el mapa no se guarda ni se recupera: se entra siempre con el infrarrojo', () => {
  assert.deepEqual([DEFAULT_OPTIONS.satelite, DEFAULT_OPTIONS.satEstilo, DEFAULT_OPTIONS.lluvia, DEFAULT_OPTIONS.peligro], [true, 'color', false, null]);
  const cargado = { ...DEFAULT_OPTIONS, lluvia: true, rayos: true, megarrayos: true, peligro: 'granizo' as const, split: 4 as const, satEstilo: 'vapor' as const, satOpacity: 0.5 };
  const g = guardable(cargado);
  for (const k of ['lluvia', 'rayos', 'megarrayos', 'peligro', 'peligros', 'split', 'satEstilo', 'satelite']) assert.ok(!(k in g), k);
  assert.deepEqual(limpiar(cargado), { ...DEFAULT_OPTIONS, satOpacity: 0.5 });
});
