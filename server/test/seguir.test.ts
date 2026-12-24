import { strict as assert } from 'node:assert';
import { appendFile, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { LongFlashMark } from '../../shared/rayos.ts';
import { lugarEn, mismo, parejo, seguir, type Nucleo, type Paso } from '../../shared/seguir.ts';
import type { SatStorm, SatStormsResponse } from '../../shared/tormentas-sat.ts';
import { momentos } from '../../src/capas/seguir.ts';
import { limpiar } from '../limpieza.ts';
import { HistoriaLargos } from '../providers/glm/historia-largos.ts';
import { Seguidor } from '../seguir.ts';

const MIN = 60_000, T0 = Date.UTC(2026, 11, 24, 12), KM = 111.32;
const n = (kmE: number, kmN: number, o: Partial<Nucleo> = {}): Nucleo => ({ lon: -60 + kmE / (KM * Math.cos((32 * Math.PI) / 180)), lat: -32 + kmN / KM, de: 1, minC: -70, perMin: 20, v: [48, 0], ...o });
/** Va al este a 48 km/h: 8 km cada 10 min. */
const fila = (k: number) => Array.from({ length: k }, (_, i) => n(i * 8, 0, { perMin: 10 + i }));
const horas = (k: number) => Array.from({ length: k }, (_, i) => T0 + i * 10 * MIN);

test('seguir: la misma para atrás y para adelante, aunque tenga una vecina que va igual', async () => {
  const c = fila(6).map((x, i) => [n(i * 8 + 25, 6, { perMin: 90 }), x]);
  const s = await seguir(horas(6), 3, c[3][1], (i) => c[i]);
  assert.deepEqual(s.pasos.map((p) => p.perMin), [10, 11, 12, 13, 14, 15]);
  assert.equal(s.viva, true);
  assert.equal(s.antes, true);
});

test('seguir: una imagen sin ella se saltea; si no vuelve, se la perdió', async () => {
  const c = fila(8).map((x, i) => (i === 3 || i > 5 ? [] : [x]));
  const s = await seguir(horas(8), 1, c[1][0], (i) => c[i]);
  assert.deepEqual(s.pasos.map((p) => (p.t - T0) / MIN), [0, 10, 20, 40, 50]);
  assert.equal(s.viva, false);
});

test('seguir: empezó en una imagen con datos o puede venir de antes', async () => {
  const c = fila(5).map((x, i) => (i < 2 ? [] : [x]));
  assert.equal((await seguir(horas(5), 4, c[4][0], (i) => c[i])).antes, false);
  assert.equal((await seguir(horas(5), 4, c[4][0], (i) => (i < 2 ? null : c[i]))).antes, true);
});

test('seguir: no salta a una tormenta lejana ni a la que es de otro', () => {
  const a = n(0, 0);
  assert.equal(mismo(a, [a], [n(70, 0)], 10), null);
  assert.equal(mismo(a, [a], [n(9, 5)], 10)?.lon, n(9, 5).lon);
  // La única que quedó cerca es la vecina, que siguió su camino.
  const b = n(14, 0, { perMin: 40 });
  assert.equal(mismo(a, [a, b], [n(22, 0)], 10), null);
});

test('recorrido parejo: mismas puntas, sin temblar; y dónde estaba entre dos imágenes', () => {
  const ps = [0, 10, 14, 30, 34, 50].map((x, i) => ({ lon: -60 + x / 100, lat: -32, t: T0 + i * 10 * MIN })), q = parejo(ps);
  assert.equal(q[0].lon, ps[0].lon);
  assert.equal(q.at(-1)!.lon, ps.at(-1)!.lon);
  const salto = (xs: { lon: number }[]) => Math.max(...xs.slice(2).map((p, i) => Math.abs(p.lon - 2 * xs[i + 1].lon + xs[i].lon)));
  assert.ok(salto(q) < salto(ps) / 2);
  assert.ok(Math.abs(lugarEn(ps, T0 + 5 * MIN)[0] - -59.95) < 1e-9);
  assert.deepEqual(lugarEn(ps, T0 - MIN), [ps[0].lon, -32]);
  assert.deepEqual(lugarEn(ps, T0 + 99 * MIN), [ps[5].lon, -32]);
});

test('momentos: en orden, cada cosa una vez y sin decir que apareció si venía de antes', () => {
  const ps: Paso[] = [5, 30, 60, 20].map((perMin, i) => ({ ...n(i * 8, 0), perMin, minC: [-60, -70, -80, -75][i], t: T0 + i * 10 * MIN, ...(i === 1 || i === 2 ? { ot: true as const } : {}), p: [i, 0, 0, 1] }));
  const m = momentos(ps);
  assert.deepEqual(m.map((x) => x.que), ['Aparece', 'Tope que sobresale', 'Más rayos, tope más frío', 'Granizo: alta']);
  assert.ok(!momentos(ps, true).some((x) => x.que.includes('Aparece')));
});

test('servidor: sigue un núcleo tocado y avisa si ahí no hay nada', async () => {
  const xs = fila(4), t = Date.now() - 3 * 3_600_000, ids = xs.map((_, i): [string, number] => [`2026358${1200 + i * 10}`, t + i * 10 * MIN]);
  let abiertas = 0;
  const s = new Seguidor(() => ids, (id) => {
    const k = ids.findIndex((x) => x[0] === id), c = xs[k];
    abiertas++;
    return { flashesFrom: 'x', storms: [{ id: 1, lon: c.lon, lat: c.lat, minC: -70, perMin: c.perMin, motion: { kmh: 48, heading: 90 }, ot: null, jump: null } as unknown as SatStorm] } as SatStormsResponse;
  });
  const r = await s.de(ids[2][0], xs[2].lon + 0.05, xs[2].lat);
  assert.equal(r?.pasos.length, 4);
  assert.deepEqual(r!.pasos[0].v, [48, 0]);
  await s.de(ids[1][0], xs[1].lon, xs[1].lat);
  assert.equal(abiertas, 4);
  assert.equal(await s.de(ids[2][0], -70, -40), null);
  assert.equal(await s.de('20263581111', xs[0].lon, xs[0].lat), null);
});

test('megarrayos de 24 h: sobreviven a un reinicio, dicen qué minutos faltan y se borran solos', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nb-meg-')), m = Math.floor(Date.now() / MIN) - 90;
  const f: LongFlashMark = { t: new Date(m * MIN + 5000).toISOString(), s: 3, km: 180, lon: -60, lat: -32, a: [-61, -32], b: [-59, -32], parts: 4, pts: [[-61, -32, 0], [-59, -32, 3]], edges: [[0, 1]] };
  const vieja = Math.floor(Date.now() / 3_600_000) - 30;
  await writeFile(join(dir, `${vieja}.meg`), '');
  const a = new HistoriaLargos(dir);
  await a.lista;
  for (const [k, xs] of [[0, [f]], [1, []], [2, []], [4, []]] as [number, LongFlashMark[]][]) await a.guardar(m + k, xs);
  await appendFile(join(dir, `${Math.floor((m + 4) / 60)}.meg`), '\n{"m":');
  const b = new HistoriaLargos(dir);
  await b.lista;
  assert.deepEqual(b.entre(m * MIN, (m + 5) * MIN), [f]);
  assert.equal(b.corrido((m + 2) * MIN), m * MIN);
  assert.equal(b.corrido((m + 4) * MIN), (m + 4) * MIN);
  assert.ok(!(await readdir(dir)).includes(`${vieja}.meg`));
  await b.podar(Date.now() + 27 * 3_600_000);
  assert.deepEqual((await readdir(dir)).filter((x) => x.endsWith('.meg')), []);
  await a.guardar(m, [f]);
  assert.equal(await limpiar([dir], Date.now() + 27 * 3_600_000), 1);
});
