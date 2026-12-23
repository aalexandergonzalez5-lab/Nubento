import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ORDEN, SIN, type VientoMedido } from '../../shared/campos.ts';
import { armar, guardarMapa, hayMapa, Mapas } from '../providers/sinoptica/mapas.ts';
import { ralearVientos, VientosSat } from '../providers/goes/vientos.ts';
import { latDe, lonDe, N, NI } from '../providers/sinoptica/grilla.ts';

const H = 3600_000;
const campo = (f: (lon: number, lat: number) => number) => Float32Array.from({ length: N }, (_, c) => f(lonDe(c % NI), latDe(Math.floor(c / NI))));
const crudos = () => {
  const c = Object.fromEntries(['sp', '10u', '10v', 'u925', 'v925', 'u850', 'v850', 'u700', 'v700', 'u500', 'v500', 'u250', 'v250', 't850', 't500', 'gh500', '2d', 'tcwv', 'mucape'].map((k) => [k, campo(() => 280)]));
  // Un remolino que gira como las bajas del sur (horario) en 60° O 35° S, y la cordillera al oeste de 69° O.
  const r = (lon: number, lat: number) => Math.exp(-(((lon + 60) / 4) ** 2) - ((lat + 35) / 4) ** 2);
  return { ...c, sp: campo((lon) => (lon < -69 ? 70000 : 101000)), u500: campo((lon, lat) => 5 * (lat + 35) * r(lon, lat)), v500: campo((lon, lat) => -5 * (lon + 60) * r(lon, lat)), u850: campo(() => 12.3) };
};
const en = (b: Uint8Array, p: (typeof ORDEN)[number], lon: number, lat: number) => new Int16Array(b.buffer)[ORDEN.indexOf(p) * N + Math.round((-10 - lat) / 0.5) * NI + Math.round((lon + 100) / 0.5)];

test('mapas: un nivel bajo tierra no se inventa, y una baja del sur da vorticidad positiva', () => {
  const b = armar(crudos());
  assert.equal(en(b, 'u850', -58, -34), 62);
  assert.equal(en(b, 'u850', -72, -34), SIN);
  assert.notEqual(en(b, 'u500', -72, -34), SIN);
  assert.ok(en(b, 'giro', -60, -35) > 20, String(en(b, 'giro', -60, -35)));
});

test('mapas: queda la corrida más nueva, se borra lo de más de un día y se lee solo la parte pedida', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nb-mapas-')), b = armar(crudos()), t = 500_000 * H;
  await guardarMapa(dir, t, t - 12 * H, b);
  await guardarMapa(dir, t, t, b);
  await guardarMapa(dir, t - 48 * H, t - 48 * H, b);
  const m = new Mapas(dir);
  await m.revisar(t - 28 * H);
  assert.deepEqual([m.tiene(t, t), m.tiene(t, t - 12 * H), m.tiene(t - 48 * H), await hayMapa(dir, t, t)], [true, false, false, true]);
  assert.equal((await readdir(dir)).length, 1);
  const z = gunzipSync((await m.leer(t, ['v850', 'u850']))!), x = new Int16Array(z.buffer, z.byteOffset, z.length / 2);
  assert.equal(x.length, 2 * N);
  assert.equal(x[N + N - 1], 62);
  assert.equal(await m.leer(t + H, ['u850']), null);
});

test('viento del satélite: una flecha por cuadro y capa, y la hora incompleta se vuelve a mirar', async () => {
  const v = (ms: number, p: number, lon = -60.2): VientoMedido => [lon, -34.2, ms, 0, p];
  assert.deepEqual(ralearVientos([v(10, 850), v(90, 850), v(11, 840), v(30, 250), v(12, 850, -58)]).map((x) => x[2]).sort((a, b) => a - b), [11, 12, 30]);
  const now = Date.UTC(2026, 11, 23, 9, 30);
  let n = 4, leidos = 0;
  const xml = () => Array.from({ length: n }, (_, i) => `<Key>ABI-L2-DMWF/2026/357/09/OR_ABI-L2-DMWF-M6C0${i}_G19_s20263570900206_e20263570909515_c2026357092008${i}.nc</Key>`).join('');
  const s = new VientosSat({ text: async (u: string) => (u.includes('/357/09/') ? xml() : '') } as never, async () => (leidos++, new Uint8Array(Float32Array.from([-60, -34, 20, 340, 850]).buffer)), null);
  await s.refresh(now, 2);
  assert.deepEqual([leidos, s.ver(now).v.length, s.ver(now).t], [4, 1, Date.UTC(2026, 11, 23, 9)]);
  await s.refresh(now, 2);
  assert.equal(leidos, 4, 'sin canales nuevos no se baja otra vez');
  n = 6;
  await s.refresh(now, 2);
  assert.equal(leidos, 10);
  assert.equal(s.ver(now + 5 * H).t, null);
});
