import { strict as assert } from 'node:assert';
import { appendFile, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cuadroDe, ralear, sirve } from '../../shared/historia.ts';
import { SAT_GRID, satCode } from '../../shared/satelite.ts';
import { LightningStore } from '../../src/capas/rayos-store.ts';
import { HistoriaRayos } from '../providers/glm/historia.ts';
import { GoesSat } from '../providers/goes/index.ts';
import { HistoriaSat } from '../providers/goes/historia.ts';

const MIN = 60_000;
const carpeta = () => mkdtemp(join(tmpdir(), 'nb-hist-'));

test('barra de tiempo: más larga, más separada, y siempre con la última', () => {
  const fin = Date.UTC(2026, 11, 23, 15, 10, 21), xs = Array.from({ length: 150 }, (_, i) => fin - (149 - i) * 10 * MIN);
  const n = (m: number) => ralear(xs, (t) => t, m);
  assert.equal(n(60).length, 7);
  assert.equal(n(360).length, 37);
  assert.equal(n(1440).length, 49);
  assert.equal(n(1440).at(-1), fin);
  assert.ok(n(1440).slice(0, -1).every((t) => new Date(t).getUTCMinutes() % 30 === 0));
  // Todo lo que muestra alguna barra se guarda.
  for (const m of [60, 360, 720, 1440]) for (const t of n(m).slice(0, -1)) assert.ok(sirve(t, fin + 15 * MIN), `${m} ${new Date(t).toISOString()}`);
  assert.ok(!sirve(fin - 10 * 60 * MIN, fin));
});

test('imagen de una hora: si falta, no se muestra una vieja en su lugar', () => {
  const f = (h: number, m: number) => ({ time: new Date(Date.UTC(2026, 0, 1, h, m)).toISOString() });
  const fs = [f(10, 0), f(10, 30), f(14, 0)];
  assert.equal(cuadroDe(fs, Date.UTC(2026, 0, 1, 10, 40)), fs[1]);
  assert.equal(cuadroDe(fs, Date.UTC(2026, 0, 1, 12, 0)), null);
  assert.equal(cuadroDe(fs, Date.UTC(2026, 0, 1, 9, 0)), null);
  assert.equal(cuadroDe(fs, null), fs[2]);
});

test('rayos de 24 h: ida y vuelta por el disco y hasta el navegador; un minuto que falta no es «sin rayos»', async () => {
  const dir = await carpeta(), m = Math.floor(Date.now() / MIN) - 120;
  const a = new HistoriaRayos(dir);
  await a.lista;
  await a.guardar(m, [{ lon: -63.12, lat: -31.42, t: m * MIN + 12_340, energyFj: 3 }]);
  await a.guardar(m + 1, []);
  // Una escritura cortada no arruina lo anterior.
  await appendFile(join(dir, `${Math.floor(m / 60)}.ray`), Buffer.from([5, 0, 9, 0, 1]));
  const b = new HistoriaRayos(dir);
  await b.lista;
  assert.deepEqual(b.entre(m * MIN, (m + 2) * MIN), [{ lon: -63.12, lat: -31.42, t: m * MIN + 12_340, energyFj: 0 }]);
  assert.equal(b.entre(m * MIN, (m + 3) * MIN), null);
  const s = new LightningStore(), h = Math.floor(m / 60);
  s.putHora(h, new Int16Array(b.hora(h).slice().buffer));
  const vistos: number[] = [];
  s.each((m - 1) * MIN, (m + 2) * MIN, (lon, _lat, t) => vistos.push(Math.round(lon * 100), t - m * MIN));
  assert.equal(vistos[0], -6312);
  assert.ok(Math.abs(vistos[1] - 12_340) < 5);
});

test('nubes de 24 h: completa lo que falta, no baja dos veces y sobrevive a un reinicio', async () => {
  const dir = await carpeta(), ahora = Date.now(), pedidos: string[] = [];
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const archivos = Array.from({ length: 145 }, (_, i) => (Math.floor(ahora / (10 * MIN)) - 1 - i) * 10 * MIN).map((t) => {
    const d = new Date(t), dia = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1, s = `${d.getUTCFullYear()}${p(dia, 3)}${p(d.getUTCHours())}${p(d.getUTCMinutes())}210`;
    return `ABI-L2-CMIPF/${d.getUTCFullYear()}/${p(dia, 3)}/${p(d.getUTCHours())}/OR_ABI-L2-CMIPF-M6C13_G19_s${s}_e${s}_c${s}.nc`;
  });
  const up = { text: async (u: string) => archivos.filter((k) => k.startsWith(u.split('prefix=')[1])).map((k) => `<Key>${k}</Key>`).join(''), bytes: async () => new Uint8Array() };
  const ir = new Uint8Array(SAT_GRID.W * SAT_GRID.H).fill(satCode(220));
  const leer = { ir: async (u: string) => (pedidos.push(u), ir), vis: async () => new Uint8Array() };
  const viejo = globalThis.setTimeout;
  // Sin la pausa entre imágenes.
  globalThis.setTimeout = ((f: () => void) => viejo(f, 0)) as never;
  try {
    const s = new GoesSat(up, leer);
    s.hist = new HistoriaSat(dir);
    await s.refresh();
    await s.completarDia();
    for (let i = 0; i < 200 && s.frames().frames.length < 13; i++) await new Promise((r) => viejo(r, 5));
    const n = s.frames(1440).frames.length;
    assert.ok(n >= 50 && n <= 62, String(n));
    assert.equal(s.frames().frames.length, 13);
    const vieja = s.frames(1440).frames[0];
    assert.equal(s.tile('ir', vieja.id, 4, 5, 9).status, 200);
    assert.ok(Math.abs(s.value(vieja.id, -64, -31)! + 53) < 1);
    const antes = pedidos.length;
    assert.ok((await readdir(dir)).length <= 85);
    const s2 = new GoesSat(up, leer);
    s2.hist = new HistoriaSat(dir);
    await s2.refresh();
    await s2.completarDia();
    assert.equal(pedidos.length - antes <= 1, true, 'tras reiniciar no se vuelve a bajar');
    assert.equal(s2.frames(1440).frames[0].id, vieja.id);
  } finally {
    globalThis.setTimeout = viejo;
  }
});
