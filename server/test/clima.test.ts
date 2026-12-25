import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarAao, armarMjo, armarPacifico, Clima, CLIMA_URL, leerChances, leerMeses, leerRueda, type Bajado } from '../providers/clima.ts';
import { encodePngRgb } from '../png.ts';
import { faseMjo, giroMjo } from '../../shared/clima.ts';
import { aaoTema, efectoAao, efectoMjo, estacion, grafDias, mjoTema, rareza, resumen, rumbo, senales, signoAao, tocaMjo } from '../../src/inicio/oscilaciones-texto.ts';
import { leer } from '../../src/inicio/grafico-clima.ts';

const NOW = Date.parse('2026-12-25T18:00:00Z');
/** Un gráfico como los de la NOAA: marco, líneas finas, el punto negro de hoy y, si va, el violeta. */
function rueda(hoy: [number, number], fin?: [number, number], marco = true): Uint8Array {
  const p = new Uint8Array(650 * 650 * 3).fill(255), pone = (x: number, y: number, c: number[]) => p.set(c, (Math.round(y) * 650 + Math.round(x)) * 3);
  if (marco) for (let k = 78; k <= 583; k++) { if (k <= 579) { pone(83, k, [0, 0, 0]); pone(583, k, [0, 0, 0]); } if (k >= 83) { pone(k, 78, [0, 0, 0]); pone(k, 579, [0, 0, 0]); } }
  for (let k = 200; k < 400; k++) { pone(k, 400, [255, 0, 0]); pone(k, 401, [0, 0, 0]); }
  const disco = ([x, y]: [number, number], r: number, c: number[]) => { const cx = 333 + x * 62.5, cy = 328.8 - y * 62.5; for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) if (a * a + b * b <= r * r) pone(Math.round(cx) + a, Math.round(cy) + b, c); };
  if (fin) disco(fin, 2.5, [190, 0, 190]);
  disco(hoy, 3.5, [0, 0, 0]);
  return encodePngRgb(650, 650, p);
}
const cerca = (a: { x: number; y: number }, x: number, y: number) => assert.ok(Math.hypot(a.x - x, a.y - y) < 0.03, JSON.stringify(a));

test('MJO: se leen el punto de hoy y el del pronóstico, y si cambió el dibujo no se inventa', () => {
  const r = leerRueda(rueda([-1.2, 0.8], [1.5, -0.5]))!;
  cerca(r.hoy, -1.2, 0.8);
  cerca(r.fin!, 1.5, -0.5);
  assert.equal(leerRueda(rueda([1, 1], undefined, false)), null);
  assert.equal(leerRueda(new Uint8Array(40)), null);
  const b = (d: Uint8Array): Bajado => ({ datos: d, cambio: Date.parse('2026-12-25T14:00:00Z') });
  const v = armarMjo(b(rueda([-1.2, 0.8])), b(rueda([-1.2, 0.8], [1.5, -0.5])), NOW)!;
  assert.deepEqual([v.hoy.dia, v.fin!.dia], ['2026-12-24', '2027-01-08']);
  assert.equal(armarMjo(b(rueda([-1.2, 0.8])), b(rueda([0.3, 0.8], [1.5, -0.5])), NOW)!.fin, null, 'si no coinciden, no hay pronóstico');
  assert.equal(armarMjo(b(rueda([-1.2, 0.8])), null, NOW + 9 * 86400_000), null, 'un gráfico viejo no es el de hoy');
});

test('MJO: las fases van de 1 a 8 al revés de las agujas, desde África', () => {
  assert.deepEqual([[-2, -1], [-1, -2], [1, -2], [2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1]].map(([x, y]) => faseMjo({ x, y })), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(giroMjo({ x: -1, y: 0 }) < 8);
});

test('El Niño y antártica: chances que suman 100 y promedios de cada mes', () => {
  const fila = (t: string, v: string) => `<tr><th>${t}</th><td>${v.split(' ').join('</td><td>')}</td></tr>`;
  const html = `<h2>ENSO Probabilities data for December 2026</h2><table>${[['DJF Dec Jan Feb', '0 0 100'], ['JFM Jan Feb Mar', '0 0 100'], ['FMA Feb Mar Apr', '0 1 99'], ['MAM Mar Apr May', '0 15 85'], ['JJA Jun Jul Aug', '35 58 7']].map(([a, b]) => fila(a, b)).join('')}</table>`;
  const c = leerChances(html)!;
  assert.equal(c.mes, 'diciembre de 2026');
  assert.deepEqual(c.x[4], { t: 'jun-jul-ago', nina: 35, neutral: 58, nino: 7 });
  assert.equal(leerChances(html.replace('<td>7<', '<td>70<')), null);
  assert.deepEqual(leerMeses(' 2026   10    0.3619\n 2026   11   -0.9945\nx'), [['2026-10', 0.3619], ['2026-11', -0.9945]]);
});

test('clima: cada fuente por su lado, y el camino de la MJO se guarda un punto por día', async () => {
  const meses = Array.from({ length: 30 }, (_, i) => ` ${2024 + Math.floor(i / 12)} ${(i % 12) + 1} 0.5000`).join('\n');
  let guardado = JSON.stringify([{ dia: '2026-12-23', x: 0, y: -1 }]);
  const file = { persistente: true, donde: '', read: async () => guardado, write: async (t: string) => { guardado = t; }, readBytes: async () => null, writeBytes: async () => undefined };
  const c = new Clima(async (u) => {
    if (u !== CLIMA_URL.meses && !u.endsWith('.png')) throw new Error('caída');
    return { datos: u === CLIMA_URL.meses ? new TextEncoder().encode(meses) : rueda([1, 1.5]), cambio: Date.parse('2026-12-25T14:00:00Z') };
  }, async () => null, file);
  const r = await c.response(NOW);
  assert.deepEqual([r.enso, r.chances, r.aao!.meses.length, r.mjo!.antes.length, faseMjo(r.mjo!.hoy)], [null, null, 24, 39, 6]);
  await c.response(NOW + 5 * 3600_000);
  assert.equal(JSON.parse(guardado).length, 40, 'el mismo día no se repite');
  assert.deepEqual([r.aao!.dias.length, r.pacifico], [0, null], 'sin los días quedan los meses');
});

test('textos: débil no significa nada para acá, y lo que no está estudiado se dice', () => {
  assert.deepEqual(['2026-12-25', '2026-03-01', '2026-07-01', '2026-11-30'].map((d) => estacion(Date.parse(`${d}T12:00:00Z`))), [0, 1, 2, 3]);
  assert.match(efectoMjo({ x: 0.2, y: 0.1 }, 0), /débil/);
  assert.match(efectoMjo({ x: 1, y: -2 }, 0), /llover más en el centro y noreste argentino/);
  assert.match(efectoMjo({ x: 1, y: -2 }, 2), /no encuentran un efecto claro/);
  assert.match(efectoAao(-1, 3), /llover más/);
  assert.match(efectoAao(1, 3), /llover menos/);
  assert.deepEqual([signoAao(0.3), signoAao(1), signoAao(-1)], ['Cerca de cero', 'Positiva', 'Negativa']);
  assert.deepEqual(Object.values(resumen({ enso: null, pacifico: null, chances: null, aao: null, mjo: null })), ['Sin datos', 'Sin datos', 'Tu zona desde 1950', 'Lluvia, campo, mar y fuegos', 'Sin datos', 'El corredor']);
  const a = { meses: [['2026-11', 1]] as [string, number][], dias: [['2026-12-24', -1.2]] as [string, number][], prono: [{ dia: '2026-12-25', medio: -1, min: -1.5, max: 0, pos: 0, neg: 28, n: 31 }], puesto: 12 };
  assert.match(aaoTema(a, NOW), /24 de diciembre/);
  assert.match(leer(grafDias(a), 1).html, /25 de diciembre, pronóstico: <b>−1,0<\/b> \(entre −1,5 y 0,0\)/);
  assert.match(leer(grafDias(a), 0).html, /24 de diciembre: <b>−1,2<\/b>$/);
  assert.match(rareza(97), /poco común/);
  assert.match(rareza(50), /valor común/);
  const baja = { ...a, dias: [['2026-12-25', 2.2]] as [string, number][], prono: Array.from({ length: 10 }, (_, k) => ({ dia: `2026-12-${26 + k}`, medio: 0.1, min: -1, max: 1, pos: 9, neg: 5, n: 31 })) };
  assert.match(rumbo(baja), /cerca de cero \(\+0,1\)\. Va en baja/);
  assert.deepEqual([1, 3, 5, 8].map((f) => tocaMjo(f, 0).c), ['menos', 'mas', '', 'menos']);
  assert.equal(tocaMjo(3, 2).c, '');
  const m = mjoTema({ hoy: { dia: '2026-12-24', x: 0.1, y: 0.1 }, fin: { dia: '2027-01-08', x: 0.2, y: 0 }, antes: [] }, NOW, true);
  assert.match(m, /Hoy está débil/);
  assert.doesNotMatch(m, /En 2 semanas/, 'si viene débil no se marca un lugar');
});

test('antártica por día: solo la última corrida, y un archivo parado no pasa por actual', () => {
  const meses = Array.from({ length: 30 }, (_, i) => ` ${2024 + Math.floor(i / 12)} ${(i % 12) + 1} 0.5000`).join('\n');
  const v = Array.from({ length: 31 }, (_, k) => [`0,${k},2026-12-24,1.0,2026-12-24`, `0,${k},2026-12-25,2.0,2026-12-25`, `3,${k},2026-12-24,-9,2026-12-27`, `1,${k},2026-12-25,${k < 10 ? 1 : -1},2026-12-26`].join('\n')).join('\n');
  const a = armarAao(meses, 'year,month,day,aao_index_cdas\n2026,12,22,-0.25\n2026,12,23,9e-1\n', `lead,member,time,aao_index,valid_time\n${v}`, NOW)!;
  assert.deepEqual(a.dias, [['2026-12-22', -0.25], ['2026-12-23', 0.9], ['2026-12-24', 1], ['2026-12-25', 2]]);
  assert.deepEqual(a.prono, [{ dia: '2026-12-26', medio: -0.35, min: -1, max: 1, pos: 10, neg: 21, n: 31 }]);
  assert.deepEqual([armarAao(meses, null, v, NOW + 20 * 86400_000)!.dias, armarAao('x', null, v, NOW)], [[], null]);
});

test('Pacífico: calor de abajo y presión, sin los meses que faltan; cada señal con su lado', () => {
  const meses = [2024, 2025, 2026].flatMap((y) => Array.from({ length: y === 2026 ? 11 : 12 }, (_, m) => ` ${y}  ${m + 1}   .56   -.49   ${m === 10 ? '2.60' : '3.31'}`)).join('\n');
  const fila = (y: number, x: string) => `${y}${`  ${x}`.repeat(y === 2026 ? 11 : 12)}${y === 2026 ? '-999.9' : ''}`;
  const p = armarPacifico(`YR MON\n${meses}`, `ANOMALY\n${[2024, 2025, 2026].map((y) => fila(y, '3.0')).join('\n')}\n STANDARDIZED    DATA\n${[2024, 2025, 2026].map((y) => fila(y, '-1.1')).join('\n')}`)!;
  assert.deepEqual([p.calor.length, p.calor.at(-1), p.ios.at(-1)], [24, ['2026-11', 2.6], ['2026-11', -1.1]]);
  const s = senales({ enso: null, chances: null, aao: null, mjo: null, pacifico: p });
  assert.deepEqual(s.map((q) => [q.t, q.v]), [['Agua de abajo', 1], ['El aire', 1]]);
  assert.match(s[0].dice, /Aflojó/);
  assert.equal(armarPacifico('nada', 'nada'), null);
});
