import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { primeraVez, resumir } from '../../shared/estadisticas.ts';
import { createEstadisticas } from '../estadisticas.ts';

const T0 = Date.parse('2026-12-25T15:00Z');
const memoria = (ini: string | null = null) => { const m = { v: ini, read: async () => m.v, write: async (t: string) => void (m.v = t), donde: 'memoria', persistente: false }; return m; };

test('estadísticas: qué es nuevo según el último día que se entró', () => {
  assert.deepEqual(primeraVez(null, '2026-12-25'), { dia: true, semana: true, mes: true });
  assert.deepEqual(primeraVez('2026-12-25', '2026-12-25'), { dia: false, semana: false, mes: false });
  assert.deepEqual(primeraVez('2026-12-21', '2026-12-25'), { dia: true, semana: false, mes: false }, 'lunes y viernes de la misma semana');
  assert.deepEqual(primeraVez('2026-12-20', '2026-12-25'), { dia: true, semana: true, mes: false }, 'el domingo es de la semana anterior');
  assert.deepEqual(primeraVez('2026-12-31', '2027-01-01'), { dia: true, semana: false, mes: true });
});

test('estadísticas: suma personas una sola vez, cuenta las abiertas y guarda solo cantidades', async () => {
  let t = T0;
  const file = memoria(), e = createEstadisticas({ file: file as never, now: () => t, guardarMs: 1 });
  const nueva = { abre: true, dia: true, semana: true, mes: true, nueva: true, pais: 'AR', equipo: 'celu', origen: 'directo', usos: ['mapa', 'mapa', 'inventada', 'toString'] };
  assert.equal(await e.visita({ t: 'aaaaaaaa1', ...nueva }, '10.9.8.7'), true);
  await e.visita({ t: 'bbbbbbbb2', ...nueva, pais: 'Marte', nueva: false }, '10.9.8.7');
  await e.visita({ t: 'aaaaaaaa1' }, '10.9.8.7');
  assert.equal(await e.visita({ t: '<b>' }, 'x'), false);
  assert.equal(await e.visita(null, 'x'), false);
  let r = await e.ver();
  assert.equal(r.ahora, 2);
  const d = r.dias[0];
  assert.deepEqual([d.d, d.personas, d.entradas, d.nuevas, d.pico, d.horas[12]], ['2026-12-25', 2, 2, 1, 2, 2]);
  assert.deepEqual([d.pais, d.usos], [{ AR: 1 }, { mapa: 2 }]);
  t += 4 * 60_000;
  r = await e.ver();
  assert.equal(r.ahora, 0, 'a los 3 minutos sin señales ya no está');
  await new Promise((f) => setTimeout(f, 20));
  assert.ok(file.v && !/10\.9\.8\.7|aaaaaaaa1/.test(file.v), 'ni la IP ni el número de la pestaña se guardan');
  const otra = createEstadisticas({ file: file as never, now: () => t });
  assert.equal((await otra.ver()).dias[0].personas, 2, 'sigue después de reiniciar');
});

test('estadísticas: si no se pudo leer lo guardado, no se pisa', async () => {
  let escribio = false;
  const e = createEstadisticas({ file: { read: async () => { throw new Error('disco'); }, write: async () => void (escribio = true) } as never, now: () => T0, guardarMs: 1 });
  await e.visita({ t: 'aaaaaaaa1', abre: true }, 'x');
  await new Promise((f) => setTimeout(f, 20));
  assert.equal(escribio, false);
});

test('estadísticas: la semana y el mes no suman dos veces a la misma persona', () => {
  const dia = (d: string, personas: number, semana: number, mes: number) => ({ d, personas, entradas: personas, semana, mes, nuevas: 0, pico: 1, horas: Array(24).fill(0), pais: {}, equipo: {}, origen: {}, usos: {} });
  const r = resumir([dia('2026-11-30', 9, 9, 9), dia('2026-12-20', 5, 5, 5), dia('2026-12-24', 4, 4, 1), dia('2026-12-25', 4, 1, 0)], '2026-12-25', 7);
  assert.deepEqual([r.hoy, r.semana, r.mes, r.personasDia, r.serie.length], [4, 5, 6, 13, 7]);
});
