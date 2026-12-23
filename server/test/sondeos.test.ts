import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';
import { tipoDe } from '../../shared/sondeo-tipo.ts';
import { graficos } from '../../src/sondeos/graficos.ts';
import { hodografa } from '../../src/sondeos/hodografa.ts';
import type { PerfilResponse } from '../../shared/sondeos.ts';
import { cuentas, enP, perfil } from '../../shared/sondeo-calc.ts';
import { analizar } from '../../shared/sondeo-analisis.ts';
import { contestarSondeo, esDelSondeo, sondeoCerca } from '../../src/sondeos/nubi.ts';
import { norm } from '../../src/asistente/entender.ts';
import { abrirZip, leerIgra } from '../providers/sondeos/igra.ts';
import { leerListado, Sondeos } from '../providers/sondeos/index.ts';
import { fechaDe, juntar, leerTemp } from '../providers/sondeos/temp.ts';

const F = new URL('./fixtures/sondeos/', import.meta.url), now = Date.parse('2026-12-22T16:31:00Z');
const lee = (f: string) => readFileSync(new URL(f, F), 'latin1');
const T12 = Date.parse('2026-12-22T12:00:00Z');
const armar = (a: string, b: string, id: string) => {
  const de = (f: string) => leerTemp(lee(f), now).find((p) => p.id === id && p.t === T12)!;
  return juntar(de(a).niveles, de(b).niveles);
};
const cerca = (a: number, b: number, tol: number, que: string) => assert.ok(Math.abs(a - b) <= tol, `${que}: ${a} y se esperaba ${b} ± ${tol}`);

test('TEMP: superficie, hora de largada y niveles del parte real de Buenos Aires', () => {
  const a = leerTemp(lee('usag02.sabm..txt'), now).find((p) => p.id === '87585')!;
  assert.equal(a.parte, 'A');
  assert.equal(new Date(a.t).toISOString(), '2026-12-22T12:00:00.000Z');
  assert.equal(new Date(a.largada!).toISOString(), '2026-12-22T11:35:00.000Z');
  assert.deepEqual([a.niveles[0].p, a.niveles[0].t, a.niveles[0].td, a.niveles[0].dir], [1004, 25.6, 22.9, 160]);
  cerca(a.niveles[0].v!, 4 * 0.514444, 0.01, 'viento');
  // Aeroparque mandó NIL: no hay parte, y no se inventa.
  assert.ok(!leerTemp(lee('usag02.sabm..txt'), now).some((p) => p.id === '87582' && p.t === T12));
});

test('TEMP: signos, depresión del rocío, presiones de más de 1000 y grupos con barras', () => {
  const [a] = leerTemp('TTAA 72121 87585 99015 01256 32510 00132 02550 33015 92750 05757 33520 85/// ///// ///// 70010 10560 34525 =', now);
  // 01256: 1,2 °C y 6 °C de depresión; 05757: −5,7 °C y 7 °C de depresión.
  assert.deepEqual(a.niveles.slice(0, 3).map((n) => [n.p, n.t, n.td]), [[1015, 1.2, -4.8], [1000, -2.5, -7.5], [925, -5.7, -12.7]]);
  assert.deepEqual([a.niveles[3].t, a.niveles[3].dir], [null, null]);
  assert.deepEqual(leerTemp('TTAA 72121 87585 NIL=', now), []);
  assert.deepEqual(leerTemp('TTAA ///// 87582 NIL=', now), []);
});

test('TEMP: un grupo corrido corta la lectura en vez de inventar niveles', () => {
  const [a] = leerTemp('TTAA 72121 87585 99015 01256 32510 92750 05757 33520=', now);
  assert.deepEqual(a.niveles.map((n) => n.p), [1015]);
});

test('TEMP: el día del parte es el último que pasó', () => {
  assert.equal(new Date(fechaDe(30, 12, now)!).toISOString(), '2026-11-30T12:00:00.000Z');
  assert.equal(new Date(fechaDe(31, 12, Date.parse('2027-01-01T05:00:00Z'))!).toISOString(), '2026-12-31T12:00:00.000Z');
});

test('Las alturas calculadas coinciden con el geopotencial que informa el parte', () => {
  for (const [a, b, id, alt] of [['usag02.sabm..txt', 'ukag02.sabm..txt', '87585', 25], ['uspy01.sgas..txt', 'ukpy01.sgas..txt', '86218', 83]] as const) {
    const txt = lee(a).split(/TTAA/).find((x) => x.includes(id) && /^\s+72/.test(x))!, g = txt.trim().split(/\s+/);
    const ps = perfil(armar(a, b, id)), z5 = Number(g.find((x, i) => i > 8 && /^50\d{3}$/.test(x))!.slice(2)) * 10;
    cerca(enP(ps, 500, 'z')! + alt, z5, 25, `z500 de ${id}`);
  }
});

test('CAPE, LCL y agua precipitable contra MetPy', () => {
  // Valores de MetPy 1.7.1 con el mismo perfil interpolado cada 5 hPa.
  const ba = cuentas(armar('usag02.sabm..txt', 'ukag02.sabm..txt', '87585')), as = cuentas(armar('uspy01.sgas..txt', 'ukpy01.sgas..txt', '86218'));
  cerca(ba.sup!.cape, 1636, 100, 'SBCAPE BA');
  cerca(ba.mez!.cape, 558, 30, 'MLCAPE BA');
  cerca(ba.agua!, 35, 1, 'agua BA');
  cerca(ba.sup!.pLcl, 965, 1, 'LCL BA');
  cerca(as.mas!.cape, 5680, 280, 'MUCAPE Asunción');
  cerca(as.mez!.cape, 1800, 60, 'MLCAPE Asunción');
});

test('Índices clásicos y movimiento de superceldas contra MetPy', () => {
  const ns = [[1000, 25, 20, 45], [900, 18, 14, 0], [800, 12, 5, 315], [700, 5, -5, 290], [500, -10, -25, 270], [400, -22, -40, 270], [300, -38, -55, 270], [200, -55, -70, 270]].map(([p, t, td, dir], i) => ({ p, t, td, dir, v: 5 + i * 5 }));
  const c = cuentas(ns);
  cerca(c.k!, 24.7, 0.1, 'K');
  cerca(c.tt!, 44.7, 0.1, 'TT');
  cerca(c.sho!, 2.0, 0.4, 'Showalter');
  cerca(c.dcape!, 668.0, 60, 'DCAPE');
  assert.ok(c.m20! > c.m10! && c.m10! > c.cero!);
  // La izquierda y la derecha quedan a 7,5 m/s del viento medio, una de cada lado.
  cerca(Math.hypot(c.izq!.u - c.media!.u, c.izq!.v - c.media!.v), 7.5, 0.01, 'izquierda');
  cerca(c.izq!.u + c.der!.u, 2 * c.media!.u, 0.01, 'simétricas');
  assert.ok(c.hel1! < 0);
  const p = { estacion: { alt: 0 }, sondeo: { niveles: ns } } as unknown as PerfilResponse;
  assert.match(hodografa(p, c)!, /class="ho-l c0".*class="ho-l c3"/s);
  // Sin viento hasta los 3 km no se dibuja.
  const corto = ns.map((n, i) => (i > 1 ? { ...n, dir: null, v: null } : n));
  assert.equal(hodografa({ ...p, sondeo: { ...p.sondeo, niveles: corto } }, cuentas(corto)), null);
});

test('El viento de superficie disparatado del parte de Asunción no entra', () => {
  const crudo = leerTemp(lee('uspy01.sgas..txt'), now).find((p) => p.t === T12)!;
  assert.ok(crudo.niveles[0].v! > 35);
  assert.equal(armar('uspy01.sgas..txt', 'ukpy01.sgas..txt', '86218')[0].v, null);
});

test('Cortante y helicidad con un viento conocido', () => {
  // Hodógrafa que gira a la izquierda con la altura (hemisferio sur): helicidad negativa para la supercelda de la izquierda.
  const ns = [[1000, 25, 20, 45], [900, 18, 14, 0], [800, 12, 5, 315], [700, 5, -5, 290], [500, -10, -25, 270], [400, -22, -40, 270], [300, -38, -55, 270], [200, -55, -70, 270]].map(([p, t, td, dir], i) => ({ p, t, td, dir, v: 5 + i * 5 }));
  const c = cuentas(ns);
  cerca(c.hel3!, -339, 12, 'helicidad (MetPy: −339)');
  assert.ok(c.cort6! > 20 && c.cort6! < 40);
  assert.ok(c.cero! > 3800 && c.cero! < 4050);
  // Sin llegar a 300 hPa no hay CAPE: null, no cero.
  assert.equal(cuentas(ns.slice(0, 6)).mez, null);
});

const zip = (txt: string) => {
  const d = deflateRawSync(Buffer.from(txt)), l = Buffer.alloc(31), c = Buffer.alloc(47), e = Buffer.alloc(22);
  l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(1, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(1, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(l.length + d.length, 16);
  return Buffer.concat([l, d, c, e]);
};
const IGRA = `#ARM00087344 2026 11 01 12 1131    2 ncdc-nws ncdc-nws -312966  -642119
21 -9999  95600   493B  100B-9999    10   180    20 
#ARM00087344 2026 12 20 12 1131    3 ncdc-nws ncdc-nws -312966  -642119
21 -9999  95600   493B  214B-9999    30   180    20 
10 -9999  92500   780B  190B-9999    40 -9999 -9999 
20 -9999   5000 20700B -580B-9999    90   270   100 
`;
test('IGRA: columnas fijas, faltantes, y nada de arriba de 100 hPa', () => {
  const s = leerIgra(abrirZip(zip(IGRA)), Date.parse('2026-12-10T00:00:00Z'));
  assert.equal(s.length, 1);
  assert.equal(s[0].largada, '2026-12-20T11:31:00.000Z');
  assert.deepEqual(s[0].niveles, [{ p: 956, t: 21.4, td: 18.4, dir: 180, v: 2 }, { p: 925, t: 19, td: 15, dir: null, v: null }]);
});

const LISTA = (h: string, xs: string[]) => xs.map((f) => `<a href="${f}">${f}</a></td><td align="right">22-Dec-2026 ${h}  </td><td>`).join('\n');
test('Baja solo los boletines que cambiaron, y un NIL no pisa un sondeo bueno', async () => {
  let hora = '12:40', nil = false;
  const pedidos: string[] = [];
  const s = new Sondeos(async (u) => {
    pedidos.push(u);
    if (u.endsWith('/us/')) return Buffer.from(LISTA(hora, ['usag02.sabm..txt', 'uspy01.sgas..txt', 'usxx99.kwbc..txt']));
    if (u.endsWith('/uk/')) return Buffer.from(LISTA(hora, ['ukag02.sabm..txt', 'ukpy01.sgas..txt']));
    const f = u.split('/').at(-1)!;
    return Buffer.from(nil ? 'USAG02 SABM 221200\nTTAA 72120 87585 NIL=' : lee(f), 'latin1');
  });
  assert.equal(s.response(now), null);
  await s.refreshGts(now);
  assert.equal(pedidos.length, 6);
  await s.refreshGts(now);
  assert.equal(pedidos.length, 8, 'sin cambios: solo los dos listados');
  const ba = () => s.response(now)!.estaciones.find((e) => e.id === '87585')!.sondeos;
  const antes = ba();
  assert.equal(antes[0].t, '2026-12-22T12:00:00.000Z');
  hora = '13:40';
  nil = true;
  await s.refreshGts(now);
  assert.deepEqual(ba(), antes);
  const p = s.perfil('87585', antes[0].t)!;
  assert.equal(p.sondeo.fuente, 'GTS');
  assert.equal(s.perfil('87585', '2026-12-01T12:00:00.000Z'), null);
  assert.equal(s.perfil('99999', null), null);

  const r = sondeoCerca(s.response(now), { lat: -34.6, lon: -58.4 }, now, (id, t) => s.perfil(id, t));
  assert.match(r.texto!, /globo de Buenos Aires \(hoy 9 h/);
  assert.match(sondeoCerca(s.response(now), { lat: -51.6, lon: -69.2 }, now, () => null).titulo, /No hay un sondeo de hoy cerca/);
});

test('Un boletín viejo que quedó en el servidor no pasa por uno de este mes', async () => {
  const s = new Sondeos(async (u) => Buffer.from(/\/u[sk]\/$/.test(u) ? LISTA('12:40', ['usch03.scci..txt']).replace('22-Dec-2026', '14-Dec-2026') : lee('usch03.scci..txt'), 'latin1'));
  await s.refreshGts(now);
  assert.deepEqual(s.response(now)!.estaciones.filter((e) => e.sondeos.length), []);
});

test('El listado del NWS se lee con su fecha', () => {
  assert.deepEqual(leerListado(LISTA('09:05', ['usag01.sabm..txt'])), [{ f: 'usag01.sabm..txt', at: Date.parse('2026-12-22T09:05:00Z') }]);
});

test('Al reiniciar con el archivo ya guardado, la fuente no figura con error', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const dir = await mkdtemp(`${(await import('node:os')).tmpdir()}/nb-sond-`), f = `${dir}/s.json`;
  const pocos = Array.from({ length: 10 }, (_, i) => ({ p: 1000 - i * 50, t: 20 - i * 3, td: 10 - i * 3, dir: null, v: null }));
  await writeFile(f, JSON.stringify({ igraAt: now - 3600_000, datos: [['87585', [{ t: now - 86400_000, A: null, B: null, igra: { largada: null, niveles: pocos }, largada: null }]]] }));
  const s = new Sondeos(async () => { throw new Error('sin red'); }, f);
  await s.cargar();
  const r = s.response(now)!;
  await rm(dir, { recursive: true });
  // La de hoy todavía no se pidió: tampoco es un error.
  assert.deepEqual(r.fuentes.map((x) => [x.id, x.ok, x.lastSuccess]), [['sondeos-igra', true, new Date(now - 3600_000).toISOString()]]);
});

const perfilBA = (): PerfilResponse => ({ estacion: { id: '87585', nombre: 'Buenos Aires', pais: 'AR', lat: -34.58, lon: -58.48, alt: 25 }, sondeo: { t: '2026-12-22T12:00:00.000Z', largada: null, fuente: 'GTS', niveles: armar('usag02.sabm..txt', 'ukag02.sabm..txt', '87585') } });

test('Temperatura convectiva contra MetPy', () => {
  // ccl de MetPy 1.7.1 con mezcla de 100 hPa; 0,3 °C es lo máximo que difirió en 45 sondeos.
  const c = cuentas(perfilBA().sondeo.niveles);
  cerca(c.conv!, 39.2, 0.3, 'convectiva');
});

test('El análisis trata cada tema una vez y nunca habla de tornados', () => {
  const xs = analizar(cuentas(perfilBA().sondeo.niveles));
  assert.deepEqual(xs.map((x) => x.id), ['energia', 'tapa', 'organizacion', 'giro', 'granizo', 'rafagas', 'lluvia', 'humedad']);
  assert.match(xs[1].texto, /mucho calor o un frente fuerte/);
  assert.doesNotMatch(JSON.stringify(xs), /tornad|NaN|null|undefined/i);
  // Un globo que no llegó alto: lo que falta no se inventa.
  const corto = analizar(cuentas(perfilBA().sondeo.niveles.filter((n) => n.p > 600)));
  assert.ok(!corto.some((x) => ['energia', 'tapa', 'granizo'].includes(x.id)));
});

test('Nubi contesta sobre el sondeo que se está mirando', () => {
  const q = perfilBA(), di = (s: string) => { const n = norm(s); assert.ok(esDelSondeo(n), s); return contestarSondeo(n, q, q, now); };
  assert.match(di('¿Puede haber granizo?').titulo, /^Granizo/);
  assert.match(di('¿hay tapa?').titulo, /^Tapa/);
  assert.match(di('¿Temperatura en 500 hPa?').titulo, /^En 500 hPa/);
  assert.match(di('¿a qué altura está el cero grado?').texto!, /sobre el nivel del mar/);
  assert.match(di('¿Hacia dónde irían las tormentas?').texto!, /izquierda/);
  assert.match(di('¿Cuánto cambió desde el anterior?').titulo, /parecida/);
  assert.equal(di('¿Qué dice este sondeo?').puntos!.length, 9);
  assert.match(contestarSondeo('cuanto cambio', q, null, now).titulo, /No tengo uno anterior/);
  // El pronóstico y los tornados no se contestan con el globo.
  for (const s of ['¿Va a llover mañana?', '¿Puede haber tornados?', '¿Llevo paraguas?']) assert.ok(!esDelSondeo(norm(s)), s);
});

test('Los gráficos por altura dicen lo mismo que el sondeo y no inventan lo que falta', () => {
  const p = perfilBA(), c = cuentas(p.sondeo.niveles), gs = graficos(p, c, c.mez), todo = JSON.stringify(gs);
  assert.deepEqual(gs.map((g) => g.id), ['fuerza', 'humedad', 'viento', 'carga']);
  assert.doesNotMatch(todo, /tornad|NaN|null|undefined|Infinity/i);
  assert.match(gs[0].dice, /hasta los 3 km/);
  assert.match(gs[2].dice, /^Abajo soplaba del sur a 4 nudos y a 6 km, del oeste a 61/);
  assert.match(gs[3].dice, /en el suelo \(77 °C\).*3,8 km \(47 °C\)/);
  // Un globo que no pasó los 600 hPa: sin parcela ni capas altas.
  const bajo = p.sondeo.niveles.filter((n) => n.p > 600), cb = cuentas(bajo), g2 = graficos({ ...p, sondeo: { ...p.sondeo, niveles: bajo } }, cb, cb.mez);
  assert.equal(g2.some((g) => g.id === 'fuerza' || g.id === 'carga'), false);
  assert.doesNotMatch(JSON.stringify(g2), /NaN|undefined|Infinity/);
});

test('El cuadro del sondeo: nivel, lo más favorable y lo segundo, sin tornados', () => {
  const p = perfilBA(), c = cuentas(p.sondeo.niveles), t = tipoDe(c)!;
  assert.deepEqual([t.n, t.top.length], [2, 2]);
  assert.equal(t.top[0], 'Ráfagas');
  assert.deepEqual(t.trae.slice(0, 2).map((x) => x.nombre), t.top);
  assert.match(t.texto, /La tapa era fuerte/);
  const con = (x: object, m: object = {}) => ({ ...c, ...x, sup: { ...c.sup!, ...m }, mez: { ...c.mez!, ...m }, mas: { ...c.mas!, ...m } });
  const malo = { cape: 3000, cin: -20 }, v = { cort6: 25, hel3: -300 };
  assert.equal(tipoDe(con(v, malo))!.n, 3);
  assert.match(tipoDe(con(v, { ...malo, cin: -250 }))!.texto, /no se formen/);
  assert.deepEqual([tipoDe(con(v, { cape: 0 }))!.n, tipoDe(con(v, { cape: 0 }))!.top], [0, []]);
  assert.equal(tipoDe(cuentas(p.sondeo.niveles.filter((n) => n.p > 600))), null);
  assert.doesNotMatch(JSON.stringify([tipoDe(con(v, malo)), contestarSondeo('que dice este sondeo', p, null, now)]), /tornad/i);
});
