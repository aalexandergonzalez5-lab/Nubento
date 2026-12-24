import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SAT_GRID } from '../../shared/satelite.ts';
import { alturaDe, derecho, paralaje } from '../../shared/paralaje.ts';
import { lluviaDe } from '../providers/lluvia/calculo.ts';
import { RR_GRID, RR_HI, rrCode, rrValue, rainWord } from '../../shared/lluvia.ts';
import { idDe, idTime, SatRain } from '../providers/lluvia/index.ts';
import { calcularEnHilo } from '../providers/lluvia/hilo.ts';
import { decodePngRgba } from '../png.ts';

const N = RR_GRID.W * RR_GRID.H;
const END = Date.UTC(2026, 11, 22, 14, 7, 30);
/** Una imagen cada 10 min hasta END, con sus rayos. `falta`: horas sin imagen. */
const base = (g: Uint8Array, falta: (t: number) => boolean = () => false) => {
  const im: { id: string; t: number }[] = [];
  for (let t = END - 30 * 3600_000; t <= END; t += 600_000) if (!falta(t)) im.push({ id: String(t), t });
  return { imagenes: () => im, ir: () => new Uint8Array(1), rayos: (): { lon: number; lat: number; t: number }[] | null => [], calcular: async () => g };
};
const AHORA = END + 11 * 60_000;
/** Celda de un punto. */
const at = (lon: number, lat: number) => Math.floor((RR_GRID.n - lat) / RR_GRID.step) * RR_GRID.W + Math.floor((lon - RR_GRID.w) / RR_GRID.step);
const P = [-60.01, -34.01] as const;
const settle = async (r: SatRain, n: number) => {
  for (let i = 0; i < 400 && r.status.items < n; i++) await new Promise((k) => setTimeout(k, 20));
};

test('códigos de lluvia: ida y vuelta con menos de 2 % de error', () => {
  for (const v of [0.1, 0.7, 5, 33, 120, 480]) assert.ok(Math.abs(rrValue(rrCode(v)) - v) / v < 0.02, String(v));
  assert.equal(rrCode(NaN), 0);
  assert.equal(rrValue(rrCode(0)), 0);
  assert.equal(rrCode(9999), 255);
  assert.ok(Math.abs(rrValue(255) - RR_HI) < 1);
  assert.equal(rainWord(0), 'sin lluvia estimada');
  assert.equal(rainWord(12), 'lluvia fuerte');
});

test('lluvia: historia, valor en un punto y disco', async () => {
  assert.equal(idDe(END + 20_000), '202612221400');
  assert.equal(idTime('202612221400'), END);
  const g = new Uint8Array(N).fill(1);
  g[at(...P)] = rrCode(12);
  g[0] = 0;
  const dir = await mkdtemp(join(tmpdir(), 'lluvia-'));
  let reads = 0;
  const make = () => new SatRain({ ...base(g), calcular: async () => (reads++, g), dir, hours: 2.2 });
  const r = make();
  await r.refresh(AHORA);
  assert.equal(r.newest(), '202612221400');
  await settle(r, 12);
  assert.equal((await r.frames('lluvia', 60)).frames.length, 7);
  assert.ok(Math.abs(r.value('202612221400', ...P)! - 12) < 0.3);
  assert.equal(r.value('202612221400', -60.5, -34), 0);
  assert.equal(r.value('202612221400', -75.999, -18.001), null, 'sin dato');
  assert.equal(r.value('202612221400', 0, 0), null, 'fuera de la región');
  // La hora que se mira: la última hasta 5 min después; muy vieja no se inventa.
  assert.equal(r.at(END - 3 * 60_000), '202612221400');
  assert.equal(r.at(END - 7 * 60_000), '202612221350');
  assert.equal(r.at(END + 60 * 60_000), null);
  const f = r.strongest(-60.1, -34, 20, END)!;
  assert.ok(Math.abs(f.mmh - 12) < 0.3 && f.km > 7 && f.km < 10);
  assert.equal(r.strongest(-61, -34, 20, END), null);
  const nu = r.nucleo(-60.1, -34, END)!;
  assert.ok(nu.mmh > 10 && nu.media > 10 && nu.ancho > 0 && nu.ancho < 10);
  assert.equal(r.nucleo(-60.1, -34, END - 48 * 3600_000), null);
  // El último archivo se termina de escribir un instante después de calcularlo.
  for (let i = 0; i < 50 && (await readdir(dir)).filter((x) => x.endsWith('.mm')).length < 12; i++) await new Promise((k) => setTimeout(k, 20));
  assert.ok((await readdir(dir)).filter((x) => x.endsWith('.mm')).length >= 12);
  const before = reads;
  assert.ok(before <= 13, `un cálculo por imagen (${before})`);
});

test('acumulados: 1 y 3 h suman lo que cae; si faltan imágenes lo dicen', async () => {
  const g = new Uint8Array(N).fill(1);
  g[at(...P)] = rrCode(6);
  // Las estaciones miden la mitad de lo que dice el satélite.
  const pluvios = Array.from({ length: 70 }, () => ({ lon: P[0], lat: P[1], mm: 72 }));
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) g[at(P[0] + x * 0.02, P[1] + y * 0.02)] = rrCode(6);
  const solo = new SatRain({ ...base(g, (t) => t < END - 2 * 3600_000), pluvios: () => pluvios });
  await solo.refresh(AHORA);
  await settle(solo, 13);
  assert.equal((await solo.frames('acum1')).frames.length, 0, 'sin el día completo no se puede ajustar: no se muestra');
  const sin = new SatRain(base(g));
  await sin.refresh(AHORA);
  await settle(sin, 144);
  assert.equal((await sin.frames('acum24')).frames.length, 0, 'sin estaciones tampoco');
  const r = new SatRain({ ...base(g, (t) => t > END - 2 * 3600_000 && t < END - 90 * 60_000), pluvios: () => pluvios });
  await r.refresh(AHORA);
  await settle(r, 142);
  const a = await r.frames('acum1');
  assert.equal(a.frames[0].coverage, 1);
  assert.equal(a.frames[0].pluvios, 70);
  assert.equal((await r.frames('acum3')).frames[0].coverage, 0.89);
  assert.ok(Math.abs(r.factor(...P, END + 60_000)! - 0.5) < 0.02);
  const s = r.sums(...P);
  assert.ok(Math.abs(s['1']! - 3) < 0.2, String(s['1']));
  assert.ok(Math.abs(s['3']! - 8) < 0.5, String(s['3']));
  assert.ok(Math.abs(s['24']! - 71) < 3, String(s['24']));
  assert.equal(r.tile('acum1', a.frames[0].id, 7, 42, 76).status, 200);
});

test('teselas: el gris es el código, y alejado una celda fuerte no se pierde', async () => {
  const g = new Uint8Array(N).fill(1);
  g[at(...P)] = 200;
  const r = new SatRain({ ...base(g), hours: 1 });
  await r.refresh(AHORA);
  for (const z of [3, 5, 7]) {
    const n = 2 ** z, la = (P[1] * Math.PI) / 180;
    const x = Math.floor(((P[0] + 180) / 360) * n), y = Math.floor(((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n);
    const t = r.tile('lluvia', '202612221400', z, x, y);
    assert.equal(t.status, 200, `zoom ${z}`);
    const px = decodePngRgba(t.body!)!.rgba;
    let max = 0;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i]);
    assert.equal(max, 200, `zoom ${z}`);
  }
  // Suavizada: el pico se mantiene y no aparece lluvia fuera de la celda y su borde.
  const n = 128, la = (P[1] * Math.PI) / 180, tx = Math.floor(((P[0] + 180) / 360) * n), ty = Math.floor(((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n);
  const llueve = (suave: boolean) => decodePngRgba(r.tile('lluvia', '202612221400', 7, tx, ty, suave).body!)!.rgba.filter((v, i) => i % 4 === 0 && v === 200).length;
  assert.ok(llueve(true) > 0 && llueve(true) <= llueve(false), `${llueve(true)} y ${llueve(false)}`);
  assert.equal(r.tile('lluvia', '202612221400', 7, 0, 0).status, 204);
  assert.equal(r.tile('lluvia', '202001010000', 7, 42, 77).status, 404);
});

test('lluvia: sin los rayos no se inventa; cuando llegan, se calcula', async () => {
  const g = new Uint8Array(N).fill(1);
  let hay = false;
  const r = new SatRain({ ...base(g), rayos: () => (hay ? [] : null), hours: 1 });
  await r.refresh(AHORA);
  assert.equal(r.newest(), null);
  assert.equal(r.status.ok, false);
  hay = true;
  await r.refresh(AHORA + 30_000);
  assert.equal(r.newest(), '202612221400');
  assert.equal(r.status.ok, true);
});

test('el cálculo: núcleo frío con rayos llueve fuerte, yunque parejo casi nada, cielo despejado cero, y se corrige el corrimiento', () => {
  const W = SAT_GRID.W, cod = (k: number) => Math.round((k - 160) / 0.7) + 1, ir = new Uint8Array(N).fill(cod(292)), [lon, lat] = [-60, -32];
  const [px, py] = paralaje(lon, lat), h = alturaDe(200);
  assert.ok(px * h > 0.05 && py * h < -0.05, 'una nube alta se ve corrida hacia el sudeste');
  const pone = (lo: number, la: number, r: number, k: number) => {
    const c = Math.floor((SAT_GRID.n - la) / SAT_GRID.step) * W + Math.floor((lo - SAT_GRID.w) / SAT_GRID.step);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) ir[c + y * W + x] = cod(k);
  };
  pone(lon + px * h, lat + py * h, 24, 222);
  pone(lon + px * h, lat + py * h, 7, 200);
  pone(-68, -45, 24, 222);
  ir.set(derecho(ir));
  const rayos: number[] = [];
  for (let i = 0; i < 400; i++) rayos.push(lon + Math.sin(i * 7) * 0.12, lat + Math.cos(i * 5) * 0.12, (i % 200) / 10);
  const g = lluviaDe(ir, ir, Float32Array.from(rayos));
  assert.ok(rrValue(g[at(lon, lat)]) > 8, `núcleo: ${rrValue(g[at(lon, lat)])}`);
  assert.ok(rrValue(g[at(-68, -45)]) < 1, `yunque: ${rrValue(g[at(-68, -45)])}`);
  assert.equal(g[at(-60, -50)], 1);
  const seco = lluviaDe(ir, ir, new Float32Array(0));
  assert.ok(rrValue(seco[at(lon, lat)]) < rrValue(g[at(lon, lat)]) / 2, 'sin rayos, mucho menos');
});

test('el hilo: varias imágenes seguidas, también con otras en espera, dan lo mismo que la cuenta directa', async () => {
  const ir = new Uint8Array(N).fill(90), r = Float32Array.from([-60, -32, 3]), igual = Buffer.from(lluviaDe(ir, null, r));
  for (const g of await Promise.all([calcularEnHilo(ir, null, r), calcularEnHilo(ir, null, r)])) assert.ok(igual.equals(g));
  assert.ok(igual.equals(await calcularEnHilo(ir, null, r)));
});
