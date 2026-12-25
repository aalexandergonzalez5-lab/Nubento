import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { PasoCampo, PuntoCampo } from '../../shared/campo.ts';
import { FWI_INICIO, dia, nivelFwi } from '../../shared/fwi.ts';
import { NADA, REGION_LLUVIA, abre } from '../../shared/mapas-clima.ts';
import type { HistoriaPunto } from '../../shared/historia-clima.ts';
import { Campo, abrirEstado, estadoNuevo, guardar, humoDe, sumarDia, type Trabajo } from '../providers/campo/index.ts';
import type { Paso } from '../providers/campo/bajar.ts';
import { N, cellOf } from '../providers/modelos/region.ts';
import { leerLluvia, mapaEnso } from '../providers/historia-clima.ts';
import { balance, casiTreinta, deltaT, diasAgro, diasSeco, et0, falta, fwiDias, giro, ith, lluviaQueViene, siembraTipica, tabla, treinta } from '../../src/inicio/campo-texto.ts';
import { confiable, fichas, filasEnso, meses, puesto, senal } from '../../src/inicio/historia-texto.ts';

const DAY = 86400_000, HORA = 3600_000, NOW = Date.parse('2026-12-25T12:00:00Z');

test('peligro de incendio: da lo mismo que la tabla publicada (Van Wagner y Pickett, 1985)', () => {
  const tabla: [number, number, number, number, number[]][] = [[17, 42, 25, 0, [87.7, 8.5, 19, 10.9, 8.5, 10.1]], [20, 21, 25, 2.4, [86.2, 10.4, 23.6, 8.8, 10.4, 9.3]]];
  let c = FWI_INICIO;
  for (const [t, h, w, r, dio] of tabla) {
    const x = dia(c, t, h, w, r, 4, 45);
    assert.deepEqual([x.ffmc, x.dmc, x.dc, x.isi, x.bui, x.fwi].map((v) => Number(v.toFixed(1))), dio);
    c = x;
  }
  assert.deepEqual([0, 5.2, 11.2, 21.3, 38, 50, 70].map(nivelFwi), [0, 1, 2, 3, 4, 5, 6]);
  // En el sur, enero seca más que julio.
  assert.ok(dia(FWI_INICIO, 25, 40, 10, 0, 1, -34).dc > dia(FWI_INICIO, 25, 40, 10, 0, 7, -34).dc);
});

const lleno = (v: number) => new Int16Array(N).fill(v);
const crudo = (d: string, mm = 0) => ({ dia: d, tn: lleno(180), tx: lleno(320), te: lleno(310), hu: lleno(300), vi: lleno(200), mm: lleno(mm), mmTarde: lleno(0) });
test('campo: arrastra los días, un día que falta no borra nada, y se guarda y se abre igual', () => {
  const e = estadoNuevo('2026-12-01');
  for (let k = 1; k <= 10; k++) sumarDia(e, crudo(`2026-12-${String(k).padStart(2, '0')}`));
  const seco = e.cod.dc[5], fwi = e.dias.at(-1)!.fwi[5];
  sumarDia(e, null);
  assert.equal(e.cod.dc[5], seco);
  assert.equal(e.dias.at(-1)!.mm[5], -32768);
  sumarDia(e, crudo('2026-12-12', 400));
  assert.ok(e.dias.at(-1)!.fwi[5] < fwi / 3, 'con 40 mm baja');
  const b = abrirEstado(guardar(e))!;
  assert.equal(b.ultimo, '2026-12-12');
  assert.deepEqual(b.dias.map((d) => d.fwi[7]), e.dias.map((d) => d.fwi[7]));
  assert.equal(b.cod.dc[9], e.cod.dc[9]);
  assert.equal(abrirEstado(Buffer.from('nada')), null);
});
const pasos = (hs = 168): Paso[] => Array.from({ length: hs / 3 }, (_, k) => ({ h: (k + 1) * 3, dt: 3, c: { te: lleno(300), hu: lleno(250), u: lleno(0), v: lleno(-50), mm: lleno(0) } }));
test('campo: del servidor al lugar, con el humo hacia donde sopla', async () => {
  const net = { text: async () => 'PT120H00M', bytes: async () => new Uint8Array() };
  const t: Trabajo = { corrida: async (id) => pasos(id === 'icon' ? 120 : 168), dias: async (ds, cada) => { for (const d of ds) cada(crudo(d)); } };
  let guardado: Buffer | null = null;
  const file = { persistente: true, donde: '', read: async () => null, write: async () => undefined, readBytes: async () => guardado, writeBytes: async (b: Uint8Array) => { guardado = Buffer.from(b); } };
  const c = new Campo(net, file as never, t, async () => ({ fuegos: { x: [[-60, -33, 20, 90]], desde: '', hasta: '' } }) as never);
  await c.renovar(NOW);
  const p = (await c.punto(-60.6, -33.9))!, m = (await c.mapa(NOW))!;
  assert.equal(p.hist!.mm.length, 120);
  assert.deepEqual(p.modelos.map((q) => q.nombre), ['ECMWF', 'GFS', 'ICON']);
  assert.equal(p.modelos[0].fwi[0][0], '2026-12-25');
  assert.equal(m.fwi[0].de, 3);
  assert.equal(abre(m.seco!.b)[cellOf(-60.6, -33.9)], 120);
  // Viento del norte de 18 km/h: 12 horas después, unos 216 km al sur.
  const h = m.humo[0].x.at(-1)!;
  assert.ok(Math.abs(h[0] + 60) < 0.02 && Math.abs(h[1] + 33 + 216 / 111.2) < 0.05);
  assert.equal(humoDe({ run: new Date(NOW - 9 * DAY), pasos: pasos() }, [-60, -33, 1, 1], NOW), null);
  assert.ok(guardado);
});

const paso = (t: number, x: Partial<PasoCampo> = {}): PasoCampo => ({ t, dt: 3, te: 24, hu: 50, u: 0, v: -3, mm: 0, ...x });
const punto = (f: (t: number, m: number) => Partial<PasoCampo> = () => ({}), mmHist: number[] = Array.from({ length: 120 }, (_, k) => (k % 10 ? 0 : 30))): PuntoCampo => ({
  hist: { desde: new Date(NOW - 120 * DAY).toISOString().slice(0, 10), tn: mmHist.map(() => 17), tx: mmHist.map(() => 30), mm: mmHist, fwi: mmHist.map(() => 10) },
  modelos: ['ECMWF', 'GFS', 'ICON'].map((nombre, m) => ({ nombre, run: '', fwi: [['2026-12-24', 1], ['2026-12-25', 10 + m * 10], ['2026-12-26', 5]], pasos: Array.from({ length: m === 2 ? 40 : 56 }, (_, k) => { const t = Date.parse('2026-12-25T03:00:00Z') + k * 3 * HORA; return paso(t, f(t, m)); }) })),
  medida: { mm: 100, pct: 50 },
});
test('incendios: el valor del medio, las horas malas, el cambio de viento y lo que falta de lluvia', () => {
  assert.deepEqual(fwiDias(punto(), NOW)[0], { dia: '2026-12-25', v: 20, hi: 30, de: 3 });
  assert.ok(treinta(paso(0, { te: 34, hu: 20, v: -10 }), undefined));
  assert.ok(!treinta(paso(0, { te: 34, hu: 20, v: -3 }), undefined) && casiTreinta(paso(0, { te: 34, hu: 20, v: -3 }), undefined));
  const t = tabla(punto((_, m) => (m ? { te: 34, hu: 20 } : {})).modelos, casiTreinta, NOW)[1].c;
  assert.deepEqual([t[0]!.si, t[0]!.de], [2, 3]);
  assert.equal(giro(punto().modelos, NOW), null);
  const g = giro(punto((q, m) => (m < 2 && q > NOW + DAY ? { v: 8 } : {})).modelos, NOW)!;
  assert.deepEqual([g.de, g.a, g.n, g.tot], ['norte', 'sur', 2, 3]);
  // Un solo modelo no alcanza.
  assert.equal(giro(punto((q, m) => (m < 1 && q > NOW + DAY ? { v: 8 } : {})).modelos, NOW), null);
  const f = falta(punto((q) => (q === NOW + 3 * HORA ? { mm: 25 } : {})), NOW)!;
  assert.deepEqual([f.mm, f.normal, f.llega], [100, 200, [25, 25]]);
  // El ICON llega a 5 días: no entra en la suma de 7.
  assert.equal(lluviaQueViene(punto(), NOW).length, 2);
  assert.deepEqual(diasSeco(punto(undefined, [9, 0, 2, 0])), { n: 3, tope: false });
  assert.equal(diasSeco(punto(undefined, [0, 0, 2, 0]))!.tope, true);
});
test('agro: la evapotranspiración, el agua que queda y los niveles', () => {
  // FAO 56, ejemplo 20: Lyon, 45,72° N, julio, 26,6 y 14,8 °C → 5,0 mm por día.
  assert.ok(Math.abs(et0(14.8, 26.6, 45.72, '2026-07-15') - 5) < 0.15);
  const lluvioso = { ...punto((q) => ({ te: new Date(q).getUTCHours() === 18 ? 30 : 17 })), medida: { mm: 270, pct: 100 } }, con = balance(lluvioso, 'soja', '2026-11-10', 'franco', -34, NOW)!, sin = balance(punto(undefined, Array(120).fill(0)), 'soja', '2026-11-10', 'franco', -34, NOW)!, arena = balance(lluvioso, 'soja', '2026-11-10', 'arenoso', -34, NOW)!;
  assert.ok(con.antes.at(-1)![1] > sin.antes.at(-1)![1] && sin.aguanta === 0);
  assert.ok(con.aguanta! > arena.aguanta!, 'la arena guarda menos');
  assert.equal(con.edad, 45);
  assert.equal(con.critico, 'antes');
  assert.ok([...con.antes, ...con.viene.flatMap((m) => m.x)].every(([, v]) => v >= 0 && v <= 100));
  assert.equal(siembraTipica('trigo', Date.parse('2027-03-01T12:00:00Z')), '2026-06-20');
  assert.ok(Math.abs(ith(30, 60) - 79.8) < 0.1);
  assert.ok(Math.abs(deltaT(paso(0, { te: 30, hu: 50 })) - 7.7) < 0.4);
  const d = diasAgro(punto((q) => (new Date(q).getUTCHours() === 9 ? { te: 1, hu: 95 } : {})), NOW);
  assert.deepEqual([d.length, d[1].tn, d[1].hoja, d[1].de], [7, 1, 3, 3]);
});

test('historia: lee el mes, el puesto, lo normal y lo que hizo cada Niño', () => {
  const b = new Uint8Array(REGION_LLUVIA.nj * 720 * 4), v = new DataView(b.buffer);
  for (let k = 0; k < b.length / 4; k++) v.setFloat32(k * 4, 20, true);
  v.setFloat32(((REGION_LLUVIA.nj - 1) * 720 + 560) * 4, -999, true);
  const m = leerLluvia(b, 2026, 0)!;
  assert.equal(m[1], 62);
  assert.equal(m[0], NADA);
  assert.equal(leerLluvia(b.subarray(8), 2026, 0), null);
  // 77 años: en los de Niño llueve el doble en primavera.
  const nino = (y: number) => y % 4 === 0, h: HistoriaPunto = { desde: 1950, mm: [], te: [], roni: [] };
  for (let y = 1950; y <= 2026; y++) for (let k = 0; k < (y === 2026 ? 11 : 12); k++) { h.mm.push((nino(y) && k >= 8 && k <= 10 ? 200 : 100) + (y === 2026 && k === 10 ? 150 : 0)); h.te.push(15 + (y === 2026 ? 2 : 0)); h.roni.push([y, k, nino(y) ? 1 : 0]); }
  const f = fichas(h, 'mm');
  assert.equal(f[0].t, 'Noviembre');
  assert.match(f[0].dice, /más que lo normal\. Es el más lluvioso desde 1950$/);
  assert.match(fichas(h, 'te')[0].dice, /2,0° más caliente que lo normal\. Es el más cálido desde 1950$/);
  assert.equal(meses(h, 'mm').length, 12);
  const p = filasEnso(h).find((q) => q.e === 'primavera')!;
  assert.equal(senal(p.x.nino), 1);
  assert.equal(p.x.nino.iguales, p.x.nino.n);
  assert.equal(puesto([[1990, 5], [2000, 1], [2010, 2], [2011, 3], [2012, 1], [2013, 2], [2014, 1], [2015, 2], [2016, 9], [2017, 8], [2018, 7], [2019, 6], [2020, 4]], 'mm'), '');
  // Un cambio de estaciones se corta; si fue hace poco, no se compara.
  const con = (y: number) => ({ ...h, te: h.te.map((_, k) => (k < (y - 1950) * 12 ? 11 : 15)) });
  assert.equal(confiable(h)!.desde, 1950);
  assert.ok(confiable(con(1975))!.desde >= 1975 && confiable(con(1975))!.desde <= 1983);
  assert.equal(confiable(con(2005)), null);
  // El mapa: una casilla con señal y las demás sin dato.
  const n = REGION_LLUVIA.ni * REGION_LLUVIA.nj, mm = new Int16Array(n * h.mm.length).fill(NADA);
  h.mm.forEach((x, k) => { mm[k * n + 3] = x!; });
  const e = abre(mapaEnso(mm, h.mm.length, h.roni).find((q) => q.e === 'primavera' && q.que === 'nino')!.b);
  assert.ok(e[3] > 30);
  assert.equal(e[4], NADA);
});
