import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Incendio } from '../../shared/incendios.ts';
import { VISTA, aBytes, deBytes, dudaDe, lugarDe, type Imagen, type Pixel } from '../providers/goes/fuegos.ts';
import { scanAngles } from '../providers/goes/abi.ts';
import { lista, sumar, type EstadoSeg } from '../providers/goes/incendios.ts';
import { dondeQueda } from '../geo/buscar.ts';
import { curvaSvg, fichaHtml, hace, listaHtml } from '../../src/inicio/seguimiento.ts';

const MIN = 60_000, HORA = 60 * MIN, T0 = Date.parse('2026-12-25T12:00:00Z');
const px = (k: number, lon: number, lat: number, mw: number, duda: 0 | 1 | 2 = 0): Pixel => ({ k, lon, lat, mw, duda });
const im = (p: Pixel[], nubes = false): Imagen => ({ px: p, vista: new Uint8Array(VISTA.W * VISTA.H).fill(nubes ? 2 : 1) });
const nuevo = (): EstadoSeg => ({ desde: 0, hora: 0, sig: 1, f: [] });
const ver = (e: EstadoSeg) => lista(e, () => 'Lugar', () => null).x;
/** `n` imágenes seguidas, desde `t`. */
const van = (e: EstadoSeg, t: number, n: number, f: (i: number) => Imagen) => { for (let i = 0; i < n; i++) sumar(e, f(i), t + i * 10 * MIN); return t + n * 10 * MIN; };

test('incendios: de ángulo del satélite a lugar, ida y vuelta', () => {
  const p = { H: 42164160, req: 6378137, rpol: 6356752.31414, lon0: -75.2 };
  for (const [lon, lat] of [[-60.8, -27.3], [-71.5, -42.9], [-50, -22]]) {
    const a = scanAngles(p, lat, lon)!, r = lugarDe(p, a[0], a[1])!;
    assert.ok(Math.abs(r[0] - lon) < 1e-6 && Math.abs(r[1] - lat) < 1e-6);
  }
  assert.equal(lugarDe(p, 0.2, 0), null);
  assert.deepEqual([10, 30, 33, 14, 15, 35, 100, 0, 40].map(dudaDe), [0, 0, 0, 1, 2, 2, null, null, null]);
  const x = im([px(5, -60.8, -27.3, 120, 1)], true);
  assert.deepEqual(deBytes(aBytes(x)), x);
});

test('incendios: crece, baja, se tapa y deja de verse', () => {
  const e = nuevo();
  let t = van(e, T0, 12, () => im([px(1, -60.8, -27.3, 100)]));
  assert.equal(ver(e)[0].estado, 'sigue');
  t = van(e, t, 6, () => im([px(1, -60.8, -27.3, 200), px(2, -60.77, -27.3, 150)]));
  assert.equal(ver(e)[0].estado, 'crece');
  t = van(e, t, 7, () => im([px(1, -60.8, -27.3, 30)]));
  assert.equal(ver(e)[0].estado, 'baja');
  // Con nubes encima no se da por apagado.
  t = van(e, t, 9, () => im([], true));
  assert.equal(ver(e)[0].estado, 'nubes');
  t = van(e, t, 9, () => im([]));
  const f = ver(e)[0];
  assert.equal(f.estado, 'sin');
  assert.equal(f.id, 1);
  assert.ok(f.curva.some((q) => q[1] === null));
  // A las 24 horas del último calor se borra.
  van(e, t + 24 * HORA, 1, () => im([]));
  assert.equal(e.f.length, 0);
});

test('incendios: ni dudas, ni destellos, ni reflejos fijos', () => {
  const e = nuevo();
  van(e, T0, 12, () => im([px(1, -67.62, -26.59, 0, 2), px(2, -63, -27, 0, 1), px(3, -70.9, -29.12, 150)]));
  assert.equal(ver(e).length, 0);
  const d = nuevo();
  van(d, T0, 10, (i) => im(i < 3 ? [px(1, -60, -30, 300)] : []));
  assert.equal(ver(d).length, 0);
});

test('incendios: el avance necesita suelo nuevo lejos, y dos que se tocan son uno', () => {
  const e = nuevo();
  van(e, T0, 30, (i) => im([px(i < 20 ? 1 : 100 + Math.floor((i - 20) / 3), i < 20 ? -65 : -64.95 + Math.floor((i - 20) / 3) * 0.04, -32, 100)]));
  assert.equal(ver(e).length, 1);
  assert.equal(ver(e)[0].avanza?.rumbo, 'este');
  const d = nuevo(), t = van(d, T0, 6, () => im([px(1, -65, -32, 50), px(2, -64.87, -32, 70)]));
  assert.equal(ver(d).length, 2);
  van(d, t, 3, () => im([px(1, -65, -32, 50), px(3, -64.935, -32, 40), px(2, -64.87, -32, 70)]));
  assert.equal(ver(d).length, 1);
  assert.equal(ver(d)[0].mw > 119, true);
  assert.equal(ver(d)[0].avanza, null);
});

test('incendios: textos sin inventar ni asustar', () => {
  const e = nuevo(), t = van(e, T0, 12, () => im([px(1, -60.8, -27.3, 100)])), r = lista(e, dondeQueda, () => [[-60.8, -27.3], [-60.8, -27.6]]), yo = { lat: -34.6, lon: -58.4 };
  assert.match(r.x[0].lugar, /Chaco$/);
  const l = listaHtml(r, 'fuertes', yo, false, t), f = fichaHtml(r.x[0], yo, t);
  assert.match(l, /No se ve ninguno a menos de 150 km/);
  assert.match(l, /hace más de 2 h/);
  assert.match(f, /Al sur<\/b><em>En las próximas 3 horas/);
  assert.match(f, /No se nota/);
  for (const x of [l, f]) assert.doesNotMatch(x, /NaN|undefined|evacu|segur|controlado(?!\.)/i);
  assert.match(listaHtml({ hora: t, x: [], otros: 0 }, 'cerca', null, false, t), /no ve ningún incendio/);
  assert.match(curvaSvg({ curva: [[T0, null]] } as Incendio), /tapado por nubes/);
  assert.equal(hace(26 * HORA), 'hace 26 h');
  assert.equal(dondeQueda(-40, -40), null);
});
