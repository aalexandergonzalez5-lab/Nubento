import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OPTIONS, limpiar } from './options.ts';

test('opciones guardadas de antes: se aprovecha lo que existe y lo demás vuelve al valor inicial', () => {
  const o = limpiar({ product: 'vrad', producto: 'colmax', rayos: true, rayosTiempo: 'radar', minutes: 30, rayosMin: 30, opacity: 0.05, splitVistas: ['vrad', 'foto'], range: 'largo', palettes: { z: 'ncei', rr: 'nb-viridis-rr' } });
  assert.equal(o.producto, 'lluvia');
  assert.equal(o.rayos, true);
  assert.equal(o.rayosMin, 30);
  assert.equal(o.rayosTiempo, 'mapa');
  assert.equal(o.minutes, DEFAULT_OPTIONS.minutes);
  assert.equal(o.opacity, 0.2);
  assert.deepEqual(o.splitVistas, ['combo', 'foto', 'vapor']);
  assert.equal(o.palettes.rr, 'nb-viridis-rr');
  assert.ok(!('range' in o) && !('product' in o));
  assert.deepEqual(limpiar(null), DEFAULT_OPTIONS);
});

test('se arranca con el infrarrojo y sin la lluvia encima; de «Severo» se guardan varios a la vez, sin repetir ni inventar', () => {
  assert.deepEqual([DEFAULT_OPTIONS.satelite, DEFAULT_OPTIONS.satEstilo, DEFAULT_OPTIONS.lluvia, DEFAULT_OPTIONS.peligros], [true, 'color', false, []]);
  assert.deepEqual(limpiar({ peligros: ['altura', 'granizo', 'granizo', 'otro'] }).peligros, ['granizo', 'altura']);
  assert.deepEqual(limpiar({ peligros: 'granizo' }).peligros, []);
});
