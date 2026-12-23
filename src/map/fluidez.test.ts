import assert from 'node:assert/strict';
import test from 'node:test';
import { bajar, equipoModesto } from './fluidez.ts';

const n = (v: number, k = 30) => Array.from({ length: k }, () => v);

test('la densidad baja solo si los cuadros tardan, de a poco, y nunca de 1', () => {
  assert.equal(bajar(2, n(17)), null);
  assert.equal(bajar(2, n(40)), 1.5);
  assert.equal(bajar(2, n(90)), 1.25);
  assert.equal(bajar(1.25, n(90)), 1);
  assert.equal(bajar(1, n(200)), null);
  assert.equal(bajar(2, n(90, 5)), null, 'con pocos cuadros no decide');
  assert.equal(bajar(2, [...n(17, 25), ...n(300, 5)]), null, 'unos cortes sueltos no alcanzan');
});

test('equipo modesto por memoria o núcleos; si el navegador no informa, no', () => {
  assert.ok(equipoModesto({ deviceMemory: 4, hardwareConcurrency: 8 }));
  assert.ok(equipoModesto({ hardwareConcurrency: 2 }));
  assert.ok(!equipoModesto({ hardwareConcurrency: 6 }));
  assert.ok(!equipoModesto({}));
});
