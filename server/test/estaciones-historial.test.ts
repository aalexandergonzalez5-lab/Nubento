import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EstacionMeteo, HistorialEstacion, PuntoHist } from '../../shared/estaciones.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { DEFAULT_PUSH_PREFS } from '../../shared/avisos-push.ts';
import { InaMeteo, leerCsv, nombreIna } from '../providers/estaciones/ina.ts';
import { Historial, leerMetarJson, mezclar } from '../providers/estaciones/historial.ts';
import { Registro, porDia } from '../providers/estaciones/registro.ts';
import { leer365, leerHorario } from '../providers/estaciones/smn.ts';
import { leerHistorialWu } from '../providers/estaciones/wu.ts';
import { check, emptyMemory, type CheckInput } from '../push/reglas.ts';
import { medidoNuevo, type EntradaMedido } from '../push/medido.ts';
import { grafico, historialHtml, marcas } from '../../src/estaciones/historial.ts';

const H = 3600_000;
const NOW = Date.parse('2026-12-21T21:40:00Z');
const est = (o: Partial<EstacionMeteo> = {}): EstacionMeteo => ({
  id: 'smn-SAEZ', red: 'SMN', pais: 'AR', nombre: 'Ezeiza', lon: -58.45, lat: -34.7, alt: 20, t: new Date(NOW - 10 * 60_000).toISOString(),
  temp: 22, rocio: null, st: null, hum: 90, viento: 40, dir: 200, rafaga: null, presion: null, presionEn: null, lluvia: null, cielo: null, ...o,
});
const lista = new Map([['aeroparque', { oaci: 'SABE', nombre: 'AEROPARQUE AERO', lon: -58.4, lat: -34.6, alt: 6 }]]);

test('SMN: archivo horario y extremas de 365 días', () => {
  const h = leerHorario([' 20122026     0  24.8   70  1010.5  100   22     AEROPARQUE AERO     ', ' 20122026     1         73  1010.9   80   20     AEROPARQUE AERO  ', ' 20122026     1  20.0   73  1010.9   80   20     NO EXISTE  '].join('\n'), lista);
  assert.deepEqual([...h.keys()], ['smn-SABE']);
  assert.deepEqual(h.get('smn-SABE')![0], [Date.parse('2026-12-20T03:00:00Z'), 24.8, 70, 22, null, null, 1010.5]);
  assert.equal(h.get('smn-SABE')![1][1], null, 'el dato que falta no corre las columnas');
  const d = leer365('FECHA    TMAX  TMIN  NOMBRE\n20122026  29.5  21.7 AEROPARQUE AERO     \n19122026        -1.2 AEROPARQUE AERO  ', lista);
  assert.deepEqual(d.get('smn-SABE'), [['2026-12-20', 29.5, 21.7], ['2026-12-19', null, -1.2]]);
});

test('Red Hidrológica: catálogo, lluvia de 1 y 24 h, y nombres', async () => {
  assert.deepEqual(['RMET- Neuquén- Neuquén', 'RMA1_VMA - Villa María', 'Paraná - Corrientes', 'RMET–Concep. del Uruguay–E. Rí', 'La Humada - La Pampa', 'PN - Calilegua - La Mesada'].map(nombreIna), ['Neuquén, Neuquén', 'Villa María', 'Paraná, Corrientes', 'Concep. del Uruguay, E. Rí', 'La Humada, La Pampa', 'Parque Nacional Calilegua, La Mesada']);
  assert.equal(leerCsv('1,a,2026-12-21T19:00:00.000Z,\n1,a,2026-12-21T19:00:00.000Z,3.5\nbasura').get(1)!.length, 1);
  const serie = (id: number, est: number, o = {}) => ({ id, estacion: { id: est, nombre: 'RMET-Prueba', geom: { coordinates: [-60, -33] }, public: true, altitud: null, red: { id: 27 }, ...o }, procedimiento: { id: 1 }, date_range: { timeend: '2026-12-21T17:00:00' } });
  const urls: string[] = [];
  const ina = new InaMeteo(async (u) => {
    urls.push(u);
    const v = /var_id=(\d+)/.exec(u)?.[1];
    if (v) return new TextEncoder().encode(JSON.stringify({ rows: v === '27' ? [serie(1, 9), serie(5, 10, { red: { id: 3 } })] : v === '53' ? [serie(2, 9)] : [] }));
    const f = (id: number, h: number, x: number) => `${id},x,${new Date(Date.parse('2026-12-21T20:00:00Z') - h * H).toISOString()},${x}`;
    return new TextEncoder().encode(/series_id=1&/.test(u) ? [f(1, 0, 35), f(1, 1, 10), f(1, 20, 5), f(1, 0, 35)].slice(0, 3).join('\n') : [f(2, 0, 21.5), f(2, 1, 99)].join('\n'));
  });
  const [e, ...mas] = await ina.refresh(NOW);
  assert.equal(mas.length, 0, 'las de otra red no entran');
  assert.deepEqual([e.id, e.nombre, e.temp, e.lluvia, e.lluvia24, e.t], ['ina-9', 'Prueba', 21.5, { mm: 35, que: 'hora' }, 50, '2026-12-21T20:00:00.000Z']);
  const h = await ina.historial('ina-9', 1, NOW);
  assert.equal(h.at(-1)![5], 35);
  assert.equal(h.find((p) => p[0] === Date.parse('2026-12-21T19:00:00Z'))![1], null, '99 °C no es un dato');
});

test('registro propio: no repite, resume por día y sobrevive a un reinicio', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nb-est-'));
  try {
    const r = new Registro(dir, NOW);
    await r.listo;
    for (let h = 80; h >= 0; h--) r.anotar([est({ t: new Date(NOW - h * H).toISOString(), temp: 20 + (h % 24) / 2, rafaga: h === 50 ? 96 : null, lluvia: { mm: h < 24 ? 2 : 0, que: 'hora' } })]);
    r.anotar([est({ t: new Date(NOW).toISOString() })]);
    assert.equal(r.puntos('smn-SAEZ', 0).length, 81);
    assert.equal(r.lluvia24('smn-SAEZ', NOW), 48);
    await r.guardar(NOW);
    await r.guardar(NOW);
    const b = new Registro(dir, NOW);
    await b.listo;
    assert.equal(b.puntos('smn-SAEZ', 0).length, 81);
    assert.deepEqual(b.diasDe('smn-SAEZ'), r.diasDe('smn-SAEZ'));
    assert.equal(b.diasDe('smn-SAEZ').find((x) => x.d === '2026-12-19')!.rafaga, 96);
    // Pasados los 31 días queda solo el resumen.
    await b.guardar(NOW + 40 * 24 * H);
    assert.equal(b.puntos('smn-SAEZ', 0).length, 0);
    assert.ok(b.diasDe('smn-SAEZ').length >= 3);
    assert.deepEqual(await readdir(dir), ['dias.jsonl']);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('por día: con pocas lecturas no se da máxima ni mínima; la lluvia de las 00 es del día anterior', () => {
  const t = Date.parse('2026-12-20T03:00:00Z');
  const [a, b] = porDia([[t, 20, null, 10, 50, 7, null]], '2026-12-21');
  assert.deepEqual([a.d, a.mm, b.d, b.max, b.rafaga], ['2026-12-19', 7, '2026-12-20', null, 50]);
  assert.equal(porDia([[t + H, 20, null, null, null, null, null]], '2026-12-20')[0].max, 20, 'el día de hoy sí');
});

test('historial: junta METAR, lo guardado y el año del SMN', async () => {
  const m = leerMetarJson(JSON.stringify([{ obsTime: (NOW - H) / 1000, temp: 28, dewp: 22, wspd: 20, wgst: 50, altim: 1005 }, { obsTime: 'x' }]));
  assert.deepEqual(m, [[NOW - H, 28, 70, 37, 93, null, 1005]]);
  assert.deepEqual(leerMetarJson(''), []);
  const p = (t: number, mm: number | null): PuntoHist => [t, null, null, 5, null, mm, null];
  assert.deepEqual(mezclar(m, [p(NOW - H + 60_000, 3)])[0], [NOW - H, 28, 70, 37, 93, 3, 1005]);
  const r = new Registro(null);
  await r.listo;
  const h = new Historial({ bajar: async () => new TextEncoder().encode(JSON.stringify([{ obsTime: (NOW - H) / 1000, temp: 28, dewp: 22, wspd: 20, wgst: 50 }])), registro: r, ina: null!, wu: null, smn365: async () => [['2026-02-01', 38.4, 21], ['2024-01-01', 45, 1]] });
  const a = await h.get(est(), 1, NOW);
  assert.deepEqual([a.extremos.rafaga, a.puntos.length], [[93, NOW - H], 1]);
  const y = await h.get(est(), 365, NOW);
  assert.deepEqual([y.extremos.max, y.puntos.length, y.periodos], [[38.4, '2026-02-01'], 0, [1, 7, 30, 365]]);
  assert.deepEqual((await h.get(est({ id: 'dmh-1', red: 'DMH' }), 7, NOW)).periodos, [1, 7, 30]);
});

test('Weather Underground: la lluvia acumulada del día pasa a lluvia por hora', () => {
  const o = (h: number, mm: number, q = 1) => ({ epoch: (NOW + h * H) / 1000, obsTimeLocal: new Date(NOW + (h - 3) * H).toISOString().replace('T', ' '), humidityAvg: 60, qcStatus: q, metric: { tempHigh: 31, tempLow: 29, tempAvg: 30, windgustHigh: 80.4, windspeedHigh: 30, windspeedAvg: 12, precipTotal: mm, pressureMax: 1003, pressureMin: 1001 } });
  const r = leerHistorialWu({ observations: [o(0, 5), o(1, 12), o(2, 12), o(3, 99, 0), o(6, 1)] });
  assert.deepEqual(r.puntos.map((p) => p[5]), [5, 7, 0, 1]);
  assert.deepEqual([r.puntos[0][4], r.puntos[0][6], r.finos[0].max], [80, 1002, 31]);
  assert.deepEqual(leerHistorialWu(null).puntos, []);
});

// ---------- notificaciones ----------
const x = (es: EstacionMeteo[], o: Partial<EntradaMedido> = {}): EntradaMedido => ({ now: NOW, lon: -58.45, lat: -34.62, estaciones: es, storms: [], url: 'u', ...o });
const nube = (o: Partial<SatStorm> = {}) => ({ id: 1, cx: -58.45, cy: -34.75, hull: [], areaKm2: 300, motion: null, signals: [], perMin: 5, ...o }) as unknown as SatStorm;

test('medido: solo cuentan las oficiales', () => {
  assert.equal(medidoNuevo({}, x([est({ id: 'wu-X', red: 'WU', rafaga: 140, cielo: 'Tormenta', lluvia: { mm: 90, que: 'hora' }, lluvia24: 300 })])), null);
  assert.match(medidoNuevo({}, x([est({ rafaga: 96 })]))!.title, /^💨 Ráfaga de 96 km\/h a 9 km de vos$/);
});

test('medido: ráfaga con tormenta desde 74; vieja, lejos o que se aleja, no', () => {
  const t = { cielo: 'Tormenta con lluvia' };
  assert.equal(medidoNuevo({}, x([est({ rafaga: 78 })])), null, 'viento común');
  assert.match(medidoNuevo({}, x([est({ rafaga: 78, ...t })]))!.body, /Medido en Ezeiza, al sur, a las 18:30, con tormenta/);
  assert.ok(medidoNuevo({}, x([est({ rafaga: 78 })], { storms: [nube()] })));
  assert.equal(medidoNuevo({}, x([est({ rafaga: 73, ...t })])), null);
  assert.equal(medidoNuevo({}, x([est({ rafaga: 99, ...t, t: new Date(NOW - H).toISOString() })])), null);
  assert.equal(medidoNuevo({}, x([est({ rafaga: 99, ...t, lat: -34.9 })])), null, '31 km');
  const lejos = est({ rafaga: 99, lat: -34.8 });
  const va = (heading: number) => ({ storms: [nube({ cy: -34.8, motion: { kmh: 40, heading } as never })] });
  assert.equal(medidoNuevo({}, x([lejos], va(180))), null, 'va para el sur');
  assert.ok(medidoNuevo({}, x([lejos], va(0))));
});

test('medido: no repite salvo que suba de nivel', () => {
  const m = {};
  const t = { cielo: 'Tormenta' };
  assert.ok(medidoNuevo(m, x([est({ rafaga: 78, ...t })])));
  assert.equal(medidoNuevo(m, x([est({ rafaga: 85, ...t })])), null);
  assert.equal(medidoNuevo(m, x([est({ rafaga: 95, ...t })]))!.important, true);
  assert.equal(medidoNuevo(m, x([est({ rafaga: 120, ...t })])), null);
  assert.ok(medidoNuevo(m, x([est({ rafaga: 78, ...t, t: new Date(NOW + 7 * H).toISOString() })], { now: NOW + 7 * H })));
});

test('medido: lluvia de 1 y 24 h; pluviómetro roto o lluvia que ya paró, no', () => {
  const ll = (mm: number, o: Partial<EstacionMeteo> = {}) => est({ red: 'INA', id: 'ina-1', lluvia: { mm, que: 'hora' }, ...o });
  assert.match(medidoNuevo({}, x([ll(35)]))!.title, /35 mm en 1 hora a 9 km/);
  assert.match(medidoNuevo({}, x([ll(4, { lluvia24: 112 })]))!.title, /112 mm en 24 horas/);
  assert.equal(medidoNuevo({}, x([ll(0, { lluvia24: 112 })])), null);
  assert.equal(medidoNuevo({}, x([ll(60, { hum: 30 })])), null);
  assert.equal(medidoNuevo({}, x([est({ lluvia: { mm: 90, que: 'dato' } })])), null, 'no se sabe de cuánto tiempo es');
});

test('medido: apagado no avisa, y con un ACP va en el mismo aviso', () => {
  const base: CheckInput = { now: NOW, lon: -58.45, lat: -34.62, prefs: { ...DEFAULT_PUSH_PREFS }, features: [], storms: [], near: null, estaciones: [est({ rafaga: 96 })], url: 'u' };
  assert.equal(check(emptyMemory(), { ...base, prefs: { ...base.prefs, medido: false } }).length, 0);
  assert.equal(check(emptyMemory(), base).length, 1);
  const d = 0.5;
  const acp = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-58.45 - d, -34.62 - d], [-58.45 + d, -34.62 - d], [-58.45 + d, -34.62 + d], [-58.45 - d, -34.62 + d], [-58.45 - d, -34.62 - d]]] }, properties: { id: 'a', capId: 'a', kind: 'acp', event: 'TORMENTAS FUERTES', level: 'naranja', onset: new Date(NOW - H).toISOString(), effective: new Date(NOW - H).toISOString(), expires: new Date(NOW + H).toISOString(), areaName: '', description: '' } };
  const out = check(emptyMemory(), { ...base, features: [acp as never] });
  assert.equal(out.length, 1);
  assert.match(out[0].body, /Ráfaga de 96 km\/h/);
});

test('ficha del historial: extremas, gráfico, y nada inventado si faltan datos', () => {
  const h: HistorialEstacion = { id: 'a', dias: 1, puntos: [[NOW - 9 * H, 20, 50, 10, null, null, 1000], [NOW - 8 * H, 21, 50, 10, 60, null, 1000], [NOW, 25, 50, 12, null, null, 1001]], porDia: [], extremos: { max: [25, NOW], min: [20, NOW - 9 * H], viento: [12, NOW], rafaga: [60, NOW - 8 * H], mm: null }, desde: NOW - 9 * H, vientoDesde: null, periodos: [1, 7], fuente: '<b>x' };
  const g = grafico(h, 'temp');
  assert.equal(/class="rm"/.exec(g) && (/d="([^"]+)" class="rm"/.exec(g)![1].match(/M/g) ?? []).length, 2, 'la línea se corta en el hueco');
  assert.match(grafico(h, 'viento'), /class="ef"/);
  assert.equal(marcas(h, 'lluvia').length, 0);
  const html = historialHtml({ dias: 1, medida: 'lluvia', h, error: null, periodos: [1, 7] });
  assert.ok(html.includes('Ráfaga máxima') && !html.includes('Lluvia total') && !html.includes('<b>x') && !html.includes('data-est-med="lluvia"'));
  assert.match(historialHtml({ dias: 1, medida: 'temp', h: null, error: '<img>', periodos: [1] }), /&lt;img&gt;/);
});
