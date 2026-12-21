import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumir } from '../providers/estaciones/resumen.ts';
import type { EstacionMeteo, PuntoHist } from '../../shared/estaciones.ts';
import { VISTAS, corteDe, corto, filtrar, verHtml, vistaDe } from '../../src/estaciones/ver.ts';

const H = 3600_000;
const NOW = Date.parse('2026-12-21T15:20:00-03:00');
/** Una lectura por hora, hasta las 15:00. */
const horas = (n: number, f: (hAtras: number) => Partial<Record<1 | 4 | 5, number>>): PuntoHist[] =>
  Array.from({ length: n }, (_, i) => {
    const k = n - 1 - i;
    const x = f(k);
    return [NOW - H / 3 - k * H, x[1] ?? null, null, null, x[4] ?? null, x[5] ?? null, null];
  });

test('resumen: máxima, mínima, ráfagas y lluvia por ventana', () => {
  const r = resumir(horas(169, (k) => ({ 1: 30 - k * 0.5, 5: 1, ...(k === 5 ? { 4: 62 } : k === 20 ? { 4: 81 } : k === 100 ? { 4: 104 } : {}) })), NOW);
  assert.deepEqual([r.tmax?.[0], r.tmin?.[0]], [30, 22.5]);
  assert.deepEqual([r.rafHoy?.[0], r.raf24?.[0], r.raf7d?.[0]], [62, 81, 104]);
  assert.deepEqual([r.mm3?.[0], r.mm24?.[0], r.mm72?.[0], r.mm7d?.[0], r.mmHoy?.[0]], [3, 24, 72, 168, 15]);
});

test('resumen: con huecos no se da una suma ni una extrema incompleta', () => {
  const r = resumir(horas(9, () => ({ 1: 20, 5: 2 })), NOW);
  assert.equal(r.mm6?.[0], 12);
  assert.deepEqual([r.mm12, r.mm24, r.mmHoy, r.tmax], [undefined, undefined, undefined, undefined]);
  // Sin lecturas hace horas: no es la lluvia de "las últimas 24 h".
  assert.equal(resumir(horas(30, () => ({ 5: 1 })), NOW + 5 * H).mm24, undefined);
  assert.deepEqual(resumir([], NOW), {});
});

test('vistas: filtro, ranking y textos', () => {
  const e = (id: string, raf: number, red: EstacionMeteo['red'] = 'SMN') => ({ id, red, nombre: `<${id}>`, t: new Date(NOW).toISOString(), temp: 20, r: { raf24: [raf, NOW] } }) as unknown as EstacionMeteo;
  const v = vistaDe('raf24');
  const xs = filtrar([e('a', 59), e('b', 60), e('c', 92, 'WU'), { ...e('d', 0), r: {} }], v, '>=60');
  assert.deepEqual(xs.map((f) => f.e.id), ['b', 'c']);
  const h = verHtml(v, '>=60', xs, NOW);
  assert.ok(h.indexOf('&lt;c&gt;') < h.indexOf('&lt;b&gt;') && !h.includes('<c>') && h.includes('2 estaciones') && h.includes('particular'));
  assert.equal(corteDe(vistaDe('temp'), '>=60'), '', 'el filtro de otra vista no se arrastra');
  assert.equal(filtrar([e('a', 0)], vistaDe('temp'), '<=0').length, 0);
  assert.deepEqual([corto(0, vistaDe('mm24')), corto(3.25, vistaDe('mm24')), corto(-2.6, vistaDe('temp'))], ['0', '3,3', '−3']);
  assert.equal(new Set(VISTAS.map((x) => x.id)).size, VISTAS.length);
  assert.equal(vistaDe('nada').id, 'temp');
});
