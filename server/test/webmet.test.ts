import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_COVERAGE_M, parseCogs, parseColormap, parseRadars } from '../providers/webmet/parse.ts';
import { httpUpstream, UpstreamError, WebMet, type Upstream } from '../providers/webmet/index.ts';
import { PRODUCTS, productById, scansFor, webmetKey } from '../providers/webmet/productos.ts';
import { simulatedDbz, simulatedUpstream, simulatedValue } from '../providers/webmet/simulacion.ts';

const GRC_TH = { colormap: 'grc_th', vmin: -20, vmax: 70 };
const fx = (f: string) => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/webmet', f), 'utf8'));

test('radares reales: 21, con centro y caja de cobertura', () => {
  const rs = parseRadars(fx('radars-pegado.json'));
  assert.equal(rs.length, 21);
  const r = rs.find((x) => x.code === 'RMA18')!;
  assert.equal(r.name, 'Santa Isabel - La Pampa');
  assert.equal(r.lat, -36.223167);
  assert.equal(r.rangeKm, 240);
  assert.ok(r.extent[0] < r.lon && r.lon < r.extent[2] && r.extent[1] < r.lat && r.lat < r.extent[3]);
});

test('/cogs/latest real (un objeto): barrido normalizado', () => {
  const [c] = parseCogs(fx('cogs-latest-RMA14-pegado.json'));
  assert.equal(c.frame.id, 7521793);
  assert.equal(c.frame.radar, 'RMA14');
  assert.equal(c.frame.time, '2026-12-16T21:17:35.000Z');
  assert.equal(c.frame.max, 25.861011505126953);
  assert.equal(c.frame.min, 11.032136917114258);
  assert.equal(c.frame.vol, '01');
  assert.deepEqual(c.style, { colormap: 'grc_th', vmin: -20, vmax: 70 });
  assert.equal(c.frame.bbox[0], -63.767832947149586);
});

test('lista de barridos reales con tormenta: 62 dBZ en RMA18', () => {
  const cs = parseCogs(fx('cogs-latest-tormenta-pegado.json'));
  assert.deepEqual(cs.map((c) => c.frame.radar), ['RMA18', 'RMA10', 'RMA17']);
  assert.equal(Math.round(cs[0].frame.max!), 62);
});

test('se descartan barridos de vigilancia y registros incompletos', () => {
  const ok = fx('cogs-latest-RMA14-pegado.json');
  const cs = parseCogs([
    ok,
    { ...ok, id: 2, radar_coverage_m: MAX_COVERAGE_M + 1 },
    { ...ok, id: 3, bbox: null },
    { ...ok, id: 4, observation_time: 'ayer' },
  ]);
  assert.deepEqual(cs.map((c) => c.frame.id), [7521793]);
});

test('largo alcance: con long solo quedan los de vigilancia, con su alcance en km', () => {
  const ok = fx('cogs-latest-RMA14-pegado.json');
  const vig = { ...ok, id: 9, vol_nr: '04', radar_coverage_m: 446340 };
  const cs = parseCogs([ok, vig], true);
  assert.deepEqual(cs.map((c) => c.frame.id), [9]);
  assert.equal(cs[0].frame.rangeKm, 446.3);
});

test('paleta real: colores válidos repartidos sobre la escala de las teselas', () => {
  const l = parseColormap(fx('colormap-info-DBZH-grc_th-pegado.json'), GRC_TH)!;
  assert.equal(l.colors.length, 253);
  assert.equal(l.colors[0], '#ffffff');
  assert.equal(l.colors.at(-1), '#ff00ff');
  assert.equal(l.vmin, -20);
  assert.equal(parseColormap({ colors: ['rojo'] }, GRC_TH), null);
});

/** Upstream falso: cuenta pedidos y puede fallar a pedido. */
function fakeUpstream() {
  const calls: string[] = [];
  let fail = false;
  const radars = fx('radars-pegado.json');
  const cog = fx('cogs-latest-RMA14-pegado.json');
  const up: Upstream = {
    simulation: false,
    async json(path) {
      const q = new URLSearchParams(path.split('?')[1]);
      calls.push(path.split('?')[0] + (q.get('radar_code') ? `:${q.get('radar_code')}` : ''));
      calls.push(`q:${q.get('radar_code')}:${q.get('product_key')}:${q.get('strategy')}:${q.getAll('vol_nr').join('+')}`);
      if (fail) throw new UpstreamError('WebMet rechazó el pedido (403)', 403);
      if (path.startsWith('/radars')) return radars;
      if (path.startsWith('/colormap')) return fx('colormap-info-DBZH-grc_th-pegado.json');
      const code = new URLSearchParams(path.split('?')[1]).get('radar_code');
      return { items: [{ ...cog, radar_code: code }] };
    },
    async tile(id, z, x, y, style) {
      calls.push(`tile:${id}/${z}/${x}/${y}:${style.colormap}:${style.vmin}:${style.vmax}`);
      return { status: 200, body: Buffer.from('png') };
    },
  };
  return { up, calls, setFail: (v: boolean) => (fail = v) };
}

test('WebMet: caché por radar, códigos desconocidos ignorados', async () => {
  let now = Date.parse('2026-12-16T22:00:00Z');
  const { up, calls } = fakeUpstream();
  const w = new WebMet(up, () => now);
  const r1 = await w.framesFor(['RMA14', 'RMA18', 'NOEXISTE']);
  assert.equal(r1.frames.length, 2);
  // Dos listas por radar: la filtrada y la sin filtrar (para rellenar huecos del filtro, ver coreHoles).
  assert.deepEqual(calls.filter((c) => c.startsWith('/cogs')).sort(), ['/cogs:RMA14', '/cogs:RMA14', '/cogs:RMA18', '/cogs:RMA18']);
  await w.framesFor(['RMA14']);
  assert.equal(calls.filter((c) => c === '/cogs:RMA14').length, 2, 'la segunda vez sale de la caché');
  now += 91_000;
  await w.framesFor(['RMA14']);
  assert.equal(calls.filter((c) => c === '/cogs:RMA14').length, 3, 'vencida la caché, vuelve a pedir (la sin filtrar ya está anotada)');
});

test('WebMet: si la fuente falla se informa el error y se conserva el último dato', async () => {
  let now = Date.parse('2026-12-16T22:00:00Z');
  const { up, setFail } = fakeUpstream();
  const w = new WebMet(up, () => now);
  await w.framesFor(['RMA14']);
  setFail(true);
  now += 120_000;
  const r = await w.framesFor(['RMA14']);
  assert.equal(r.frames.length, 1);
  assert.equal(r.status.ok, false);
  assert.match(r.status.error!, /403/);
});

test('WebMet: teselas en caché y pedidos simultáneos unificados', async () => {
  const { up, calls } = fakeUpstream();
  const w = new WebMet(up);
  await Promise.all([w.tile('colmax', 1, 7, 42, 77), w.tile('colmax', 1, 7, 42, 77)]);
  await w.tile('colmax', 1, 7, 42, 77);
  assert.deepEqual(calls.filter((c) => c.startsWith('tile:')), ['tile:1/7/42/77:grc_rain:-30:70']);
  // Cada producto pide su paleta; un producto inventado no llega a WebMet.
  await w.tile('vrad', 2, 7, 42, 77);
  assert.equal(calls.at(-1), 'tile:2/7/42/77:grc_vrad:-30:30');
  assert.equal((await w.tile('cualquiera', 3, 7, 42, 77)).status, 404);
  assert.equal(calls.filter((c) => c.startsWith('tile:')).length, 2);
});

test('simulación: marcada como tal, barridos cada 10 min y teselas PNG', async () => {
  const now = Date.parse('2026-12-16T22:00:00Z');
  const w = new WebMet(simulatedUpstream(() => now), () => now);
  const info = await w.info();
  assert.equal(info.simulation, true);
  assert.match(info.status.label, /SIMULACIÓN/);
  const { frames } = await w.framesFor(['RMA18']);
  assert.ok(frames.length >= 9);
  const dt = (Date.parse(frames[1].time) - Date.parse(frames[0].time)) / 60_000;
  assert.equal(dt, 10);
  const t = await w.tile('colmax', frames.at(-1)!.id, 6, 20, 39);
  assert.equal(t.status, 200);
  assert.equal(t.body!.subarray(1, 4).toString(), 'PNG');
  // la celda fuerte existe en algún momento del ciclo
  assert.ok(simulatedDbz(-37.2, -66.2, Date.UTC(2026, 0, 1)) > 55);
});

test('productos: solo los públicos de WebMet, VRAD sin filtrar, claves y paletas reales', () => {
  const real = fx('productos-real.json').products as { product_key: string; see_in_open: boolean; min_value: number; max_value: number; unit: string }[];
  for (const p of PRODUCTS) {
    for (const k of [p.filteredKey, p.rawKey].filter(Boolean)) {
      const r = real.find((x) => x.product_key === k);
      assert.ok(r, `${k} existe en /products`);
      assert.equal(r!.see_in_open, true, `${k} es público en WebMet`);
    }
  }
  assert.equal(productById('vrad')!.filteredKey, null);
  assert.equal(webmetKey(productById('vrad')!, true), 'VRADo');
  assert.equal(webmetKey(productById('colmax')!, true), 'COLMAX');
  assert.equal(webmetKey(productById('colmax')!, false), 'COLMAXo');
  // Las paletas elegidas son las que /colormap/info da por defecto, con su misma escala.
  for (const [id, file] of [['colmax', 'colormap-COLMAX-OHMC_dBZ-real.json'], ['vrad', 'colormap-VRADo-OHMC_VRAD-real.json'], ['zdr', 'colormap-ZDR-grc_zdr-real.json']] as const) {
    const j = fx(file);
    const p = productById(id)!;
    assert.deepEqual([j.colormap, j.vmin, j.vmax], [p.style.colormap, p.style.vmin, p.style.vmax], id);
  }
  // Los AR no publican ZDR con su estrategia; VRAD sí.
  const ar = (fx('productos-AR-real.json').products as { product_key: string }[]).map((p) => p.product_key);
  assert.ok(!ar.includes('ZDR') && ar.includes('VRADo'));
});

test('barridos reales de VRADo y COLMAX: valores y alcance de cada producto', () => {
  const v = parseCogs(fx('cogs-lista-RMA1-VRADo-real.json'));
  assert.ok(v.length > 0);
  assert.ok(v.every((c) => c.frame.vol === '02'), 'VRAD viene en el volumen 02');
  assert.ok(v.some((c) => c.frame.min! < 0 && c.frame.max! > 0), 'velocidades hacia y desde el radar');
  const raw = fx('cogs-lista-RMA1-VRADo-real.json').cogs[0];
  assert.equal(raw.radar_coverage_m, 116580);
  const z = parseCogs(fx('cogs-lista-RMA1-COLMAX-real.json'));
  assert.ok(z.length > 0 && z.every((c) => c.frame.min! >= 11), 'COLMAX filtrado arranca en ~11 dBZ');
});

test('WebMet: cada radar se pide con su estrategia y cada producto con su clave', async () => {
  const { up, calls } = fakeUpstream();
  const w = new WebMet(up);
  await w.framesFor(['RMA1', 'AR5'], 'vrad', true);
  const qs = calls.filter((c) => c.startsWith('q:') && !c.startsWith('q:null'));
  assert.deepEqual(qs.sort(), ['q:AR5:VRADo:1000:02+03', 'q:RMA1:VRADo:0315:01+02']);
  const r = await w.framesFor(['RMA1'], 'zdr', false);
  assert.equal(r.product, 'zdr');
  assert.equal(r.filtered, false);
  assert.equal(calls.at(-1), 'q:RMA1:ZDRo:0315:01+02');
  const d = await w.framesFor(['RMA1'], 'inventado');
  assert.equal(d.product, 'colmax');
  assert.equal(scansFor('XYZ').length, 2, 'prefijo desconocido: todas las estrategias');
});

test('simulación por producto: velocidad positiva alejándose del radar, ZDR bajo con granizo, ruido solo sin filtrar', async () => {
  const r = { center_lat: -36, center_long: -64 };
  const t = Date.UTC(2026, 0, 1);
  // Al este del radar el viento del oeste (u > 0) se aleja: velocidad positiva.
  const east = simulatedValue('VRADo', -36, -63.9, t, r);
  const west = simulatedValue('VRADo', -36, -64.1, t, r);
  if (east !== null && west !== null) assert.ok(east > 0 && west < 0);
  // Celda fuerte (> 56 dBZ) al inicio del ciclo en (-37.2, -66.2): ZDR cerca de 0.
  const cell = { center_lat: -37.2, center_long: -66.5 };
  assert.ok(simulatedValue('ZDR', -37.2, -66.2, t, cell)! < 1);
  // El filtrado nunca tiene valores por debajo del umbral; el crudo sí puede.
  let rawLow = 0;
  for (let i = 0; i < 400; i++) {
    const lat = -36 + (i % 20) * 0.02;
    const lon = -64 + Math.floor(i / 20) * 0.02;
    const f = simulatedValue('COLMAX', lat, lon, t, r);
    const o = simulatedValue('COLMAXo', lat, lon, t, r);
    if (f !== null) assert.ok(f >= 11);
    if (o !== null && o < 11) rawLow++;
  }
  assert.ok(rawLow > 0, 'el crudo muestra ecos débiles o de terreno');
  const now = Date.parse('2026-12-16T22:00:00Z');
  const w = new WebMet(simulatedUpstream(() => now), () => now);
  const info = await w.info();
  assert.deepEqual(info.products.map((p) => p.id), ['colmax', 'dbzh', 'vrad', 'zdr', 'lluvia', 'granizo', 'rotacion', 'srv', 'divergencia', 'acumulado']);
  assert.ok(info.products.every((p) => p.legend && p.legend.colors.length > 100));
  assert.deepEqual(info.products.map((p) => p.encoding?.colormap), ['grc_rain', 'grc_rain', 'grc_vrad', 'grc_zdr', 'grc_rain', 'grc_zdr', 'grc_vrad', 'grc_vrad', 'grc_vrad', 'nubento-acumulado']);
  const g = await w.framesFor(['RMA1'], 'granizo');
  assert.ok(g.frames.length > 0 && g.frames.every((f) => typeof f.pair === 'number' && f.pair !== f.id), 'cada barrido de ZDR trae su Z de la misma hora');
  const rot = await w.framesFor(['RMA1'], 'rotacion');
  assert.ok(rot.frames.length > 0 && rot.frames.every((f) => typeof f.pair === 'number'), 'cada barrido de velocidad trae su Z');
  const { frames } = await w.framesFor(['RMA1'], 'vrad');
  const tile = await w.tile('vrad', frames.at(-1)!.id, 7, 42, 76);
  assert.equal(tile.status, 200);
  assert.equal((await w.framesFor(['AR5'], 'zdr')).frames.length, 0);
});

test('paletas lectoras: un color distinto por escalón (para leer el valor de cada píxel)', () => {
  for (const [id, file] of [['colmax', 'colormap-COLMAX-grc_rain-real.json'], ['vrad', 'colormap-VRADo-grc_vrad-real.json'], ['zdr', 'colormap-ZDR-grc_zdr-real.json']] as const) {
    const p = productById(id)!;
    const l = parseColormap(fx(file), p.encode)!;
    const distinct = new Set(l.colors).size;
    assert.ok(distinct >= 255, `${id}: ${distinct} colores distintos`);
    assert.equal(fx(file).colormap, p.encode.colormap);
  }
});

test('núcleos y topes del OHMC: cada núcleo con su tope y su máximo (respuesta real)', async () => {
  const { parseTopsFeatures, parseTopsList } = await import('../providers/webmet/parse.ts');
  const list = parseTopsList(JSON.parse(readFileSync(new URL('./fixtures/webmet/tops-cores-lista-real.json', import.meta.url), 'utf8')));
  assert.ok(list.length > 0 && list.every((r) => r.id > 0 && r.radar && !Number.isNaN(Date.parse(r.time))));
  const cores = parseTopsFeatures(JSON.parse(readFileSync(new URL('./fixtures/webmet/tops-cores-features-real.json', import.meta.url), 'utf8')));
  assert.equal(cores.length, 7);
  assert.equal(cores[0].dbz, 51);
  assert.equal(cores[0].maxDbz, 55);
  // Los 7 topes se reparten uno por núcleo.
  assert.equal(cores.filter((c) => c.topM !== null).length, 7);
  assert.ok(cores.every((c) => c.topM === null || (c.topM > 1000 && c.topM < 20000)));
});

test('después de un 403 no se le insiste a WebMet: pausa de 5 minutos, más larga si sigue', async () => {
  let t = 0, pedidos = 0, codigo = 403;
  const u = httpUpstream('https://x', (async () => (pedidos++, new Response('{}', { status: codigo }))) as typeof fetch, () => t);
  await assert.rejects(u.json('/radars'), /403/);
  await assert.rejects(u.json('/radars'), /403/);
  await assert.rejects(u.tile(1, 1, 1, 1, { colormap: 'a', vmin: 0, vmax: 1 }), /403/);
  assert.equal(pedidos, 1);
  t = 5 * 60_000;
  await assert.rejects(u.json('/radars'), /403/);
  assert.equal(pedidos, 2);
  t = 14 * 60_000;
  await assert.rejects(u.json('/radars'), /403/);
  assert.equal(pedidos, 2);
  t = 15 * 60_000;
  codigo = 200;
  await u.json('/radars');
  await u.json('/radars');
  assert.equal(pedidos, 4);
});
