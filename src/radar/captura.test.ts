import { test } from 'node:test';
import assert from 'node:assert/strict';
import { videoFrames } from './captura.ts';
import { nearestSlot, type Slot } from './logic.ts';

test('video: solo cuadros con dato en todos los paneles, los últimos', () => {
  assert.deepEqual(videoFrames(6, (i) => i >= 2 && i !== 4), [2, 3, 5]);
  assert.deepEqual(videoFrames(20, () => true, 3), [17, 18, 19]);
});

test('video: si casi ninguno está completo, igual sale con los que haya', () => {
  assert.deepEqual(videoFrames(3, (i) => i === 0), [0, 1, 2]);
});

test('panel: un cuadro sin barridos no se elige aunque sea el más cercano', () => {
  const f = [{}] as unknown as Slot['frames'];
  const slots: Slot[] = [{ time: 0, frames: f }, { time: 600, frames: [] }];
  assert.equal(nearestSlot(slots, 600, 1000), slots[0]);
  assert.equal(nearestSlot(slots, 600, 100), null);
});
