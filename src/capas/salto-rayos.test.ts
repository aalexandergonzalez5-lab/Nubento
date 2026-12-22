import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lightningJump } from '../../shared/salto-rayos.ts';

const MIN = 60_000;
const end = Date.UTC(2026, 11, 17, 18, 0);

test('salto de rayos: sube más de 2σ y con ritmo suficiente; se recuerda su hora', () => {
  assert.equal(lightningJump([4, 5, 4, 5, 4, 5, 4, 5, 4, 5], end), null);
  // Subió de golpe pero son muy pocos rayos: no cuenta.
  assert.equal(lightningJump([0, 0, 0, 0, 0, 0, 0, 0, 0, 3], end), null);
  assert.equal(lightningJump([4, 5, 4, 5, 4, 5, 4, 5, 5, 20], end)!.at, end);
  assert.equal(lightningJump([4, 5, 4, 5, 4, 5, 4, 16, 15, 15], end)!.at, end - 4 * MIN);
});
