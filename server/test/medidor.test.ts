import { strict as assert } from 'node:assert';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { diasParaLlenar, holgura, traficoMes, type DiaServidor } from '../../shared/servidor.ts';
import { createMedidor, txDe, type Lectura } from '../medidor.ts';

const dia = (d: string, disco: number, tx = 0): DiaServidor => ({ d, disco, tx, cpuMax: 0, memMax: 0, pedidos: 0, fallas: 0, arranques: 0 });

test('medidor: procesador, red y pedidos salen de la diferencia entre dos lecturas', async () => {
  let t = Date.parse('2026-12-25T15:00Z'), guardado = '';
  const l: Lectura = { ocupado: 100, total: 1000, tx: 5e9, memUsada: 2e9, memTotal: 8e9, disco: { usado: 20e9, total: 100e9 } };
  const m = createMedidor({ file: { read: async () => null, write: async (x: string) => void (guardado = x) } as never, datos: `${tmpdir()}/no-existe-nubento`, leer: async () => ({ ...l }), now: () => t, reloj: false });
  await m.medir();
  assert.equal((await m.ver()).cpu, null, 'con una sola lectura no se sabe');
  m.anotar(100, 200); m.anotar(300, 500);
  t += 60_000;
  Object.assign(l, { ocupado: 350, total: 2000, tx: 6e9 });
  await m.medir();
  // La máquina se reinició: el contador de red empezó de cero.
  t += 60_000;
  Object.assign(l, { ocupado: 450, total: 3000, tx: 1e9 });
  await m.medir();
  const s = await m.ver();
  assert.equal(Math.round(s.cpu! * 10), 175);
  assert.deepEqual([s.dias[0].tx, s.dias[0].cpuMax, s.dias[0].memMax, s.dias[0].arranques, s.dias[0].fallas], [2e9, 25, 25, 1, 1]);
  assert.deepEqual([s.tarda, s.pedidos24, s.fallas24, s.porMinuto], [200, 2, 1, 0.4]);
  assert.ok(JSON.parse(guardado).dias.length === 1);
});

test('medidor: la red suma solo las placas de verdad', () => {
  assert.equal(txDe('Inter-| x\n face |bytes\n    lo: 9 0 0 0 0 0 0 0 9 0\n  eth0: 5 0 0 0 0 0 0 0 77 0\nens18:1 0 0 0 0 0 0 0 3 0\ndocker0: 1 0 0 0 0 0 0 0 8 0'), 80);
});

test('servidor: cuánto falta', () => {
  assert.deepEqual([10, 75, 90].map(holgura), ['bien', 'atento', 'lleno']);
  assert.equal(diasParaLlenar([dia('2026-12-01', 10e9), dia('2026-12-11', 20e9)], 100e9), 80);
  assert.equal(diasParaLlenar([dia('2026-12-10', 10e9), dia('2026-12-11', 20e9)], 100e9), null, 'con dos días no se sabe');
  assert.equal(diasParaLlenar([dia('2026-12-01', 20e9), dia('2026-12-11', 20e9)], 100e9), null, 'no crece');
  assert.equal(traficoMes([dia('2026-11-30', 0, 5), dia('2026-12-01', 0, 7), dia('2026-12-02', 0, 1)], '2026-12-25'), 8);
});
