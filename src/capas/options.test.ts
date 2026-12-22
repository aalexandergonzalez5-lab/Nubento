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
  assert.deepEqual(o.splitVistas, ['color', 'foto', 'vapor']);
  assert.equal(o.palettes.rr, 'nb-viridis-rr');
  assert.ok(!('range' in o) && !('product' in o));
  assert.deepEqual(limpiar(null), DEFAULT_OPTIONS);
});
