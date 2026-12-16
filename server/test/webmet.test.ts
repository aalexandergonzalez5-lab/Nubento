import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_COVERAGE_M, parseCogs, parseColormap, parseRadars } from '../providers/webmet/parse.ts';
import { DEFAULT_STYLE, UpstreamError, WebMet, type Upstream } from '../providers/webmet/index.ts';
import { simulatedDbz, simulatedUpstream } from '../providers/webmet/simulacion.ts';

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
  assert.equal(c.frame.dbzMax, 25.861011505126953);
  assert.equal(c.frame.vol, '01');
  assert.deepEqual(c.style, { colormap: 'grc_th', vmin: -20, vmax: 70 });
  assert.equal(c.frame.bbox[0], -63.767832947149586);
});

test('lista de barridos reales con tormenta: 62 dBZ en RMA18', () => {
  const cs = parseCogs(fx('cogs-latest-tormenta-pegado.json'));
  assert.deepEqual(cs.map((c) => c.frame.radar), ['RMA18', 'RMA10', 'RMA17']);
  assert.equal(Math.round(cs[0].frame.dbzMax!), 62);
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

test('paleta real: colores válidos repartidos sobre la escala de las teselas', () => {
  const l = parseColormap(fx('colormap-info-DBZH-grc_th-pegado.json'), DEFAULT_STYLE)!;
  assert.equal(l.colors.length, 253);
  assert.equal(l.colors[0], '#ffffff');
  assert.equal(l.colors.at(-1), '#ff00ff');
  assert.equal(l.vmin, -20);
  assert.equal(parseColormap({ colors: ['rojo'] }, DEFAULT_STYLE), null);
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
      calls.push(path.split('?')[0] + (path.includes('radar_code=') ? `:${new URLSearchParams(path.split('?')[1]).get('radar_code')}` : ''));
      if (fail) throw new UpstreamError('WebMet rechazó el pedido (403)', 403);
      if (path.startsWith('/radars')) return radars;
      if (path.startsWith('/colormap')) return fx('colormap-info-DBZH-grc_th-pegado.json');
      const code = new URLSearchParams(path.split('?')[1]).get('radar_code');
      return { items: [{ ...cog, radar_code: code }] };
    },
    async tile(id, z, x, y) {
      calls.push(`tile:${id}/${z}/${x}/${y}`);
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
  assert.deepEqual(calls.filter((c) => c.startsWith('/cogs')).sort(), ['/cogs:RMA14', '/cogs:RMA18']);
  await w.framesFor(['RMA14']);
  assert.equal(calls.filter((c) => c === '/cogs:RMA14').length, 1, 'la segunda vez sale de la caché');
  now += 91_000;
  await w.framesFor(['RMA14']);
  assert.equal(calls.filter((c) => c === '/cogs:RMA14').length, 2, 'vencida la caché, vuelve a pedir');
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
  await Promise.all([w.tile(1, 7, 42, 77), w.tile(1, 7, 42, 77)]);
  await w.tile(1, 7, 42, 77);
  assert.equal(calls.filter((c) => c.startsWith('tile:')).length, 1);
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
  const t = await w.tile(frames.at(-1)!.id, 6, 20, 39);
  assert.equal(t.status, 200);
  assert.equal(t.body!.subarray(1, 4).toString(), 'PNG');
  // la celda fuerte existe en algún momento del ciclo
  assert.ok(simulatedDbz(-37.2, -66.2, Date.UTC(2026, 0, 1)) > 55);
});
