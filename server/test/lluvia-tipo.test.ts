import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RR_GRID } from '../../shared/lluvia.ts';
import { bulboHumedo, diaFrio, granizoTxt, TIPOS, tipoEn } from '../../shared/tipo-precip.ts';
import { decodePngRgba } from '../png.ts';
import { SatRain } from '../providers/lluvia/index.ts';
import { tiposDe, zonasDe } from '../providers/lluvia/tipo.ts';
import { latOf, N, NI } from '../providers/modelos/region.ts';

const G = RR_GRID, en = (lon: number, lat: number) => Math.floor((G.n - lat) / G.step) * G.W + Math.floor((lon - G.w) / G.step);
/** Más frío hacia el sur: 0 °C en 45° S. */
const bulbo = Float32Array.from({ length: N }, (_, k) => 45 + latOf(Math.floor(k / NI)));

test('bulbo húmedo y qué cae', () => {
  assert.ok(Math.abs(bulboHumedo(20, 50) - 13.7) < 0.1, 'el ejemplo de Stull');
  assert.ok(bulboHumedo(2, 40) < 0, 'con aire seco nieva con más de 0 °C');
  const q = (tw: number, p: Parameters<typeof tipoEn>[1] = null, r = false) => TIPOS[tipoEn(tw, p, r)];
  assert.deepEqual([q(-3), q(0.8), q(3), q(3, null, true), q(-3, null, true), q(8, null, true), q(-2, 'engelante'), q(4, 'hielo'), q(NaN)], ['nieve', 'aguanieve', 'lluvia', 'graupel', 'nieve', 'lluvia', 'engelante', 'lluvia', 'lluvia']);
  assert.equal(granizoTxt(true), 'graupel/granizo');
  assert.equal(granizoTxt(), 'granizo');
  assert.deepEqual([diaFrio([{ tmax: 8 }, { tmax: null }]), diaFrio([{ tmax: 20 }]), diaFrio([])], [true, false, false]);
});

test('el tipo de cada celda: solo donde llueve, con los rayos cerca', () => {
  const g = new Uint8Array(G.W * G.H).fill(1);
  for (const [lon, lat] of [[-70, -50], [-65, -43], [-65, -41], [-60, -30]]) g[en(lon, lat)] = 90;
  const t = tiposDe(g, bulbo, null, [{ lon: -65.05, lat: -43 }, { lon: -60, lat: -30 }]);
  assert.deepEqual([t[en(-70, -50)], t[en(-65, -43)], t[en(-65, -41)], t[en(-60, -30)], t[en(-70, -52)]], [1, 3, 0, 0, 0]);
  assert.deepEqual(zonasDe(t), [], 'celdas sueltas no se nombran');
});

test('la tesela trae abajo qué cae, solo si se pide y hay algo que no es lluvia', async () => {
  const now = Date.now(), t0 = Math.floor(now / 600_000) * 600_000 - 1200_000, g = new Uint8Array(G.W * G.H).fill(1);
  for (let lat = -47; lat > -49; lat -= 0.02) for (let lon = -70; lon < -68; lon += 0.02) g[en(lon, lat)] = 90;
  let hay = false;
  const r = new SatRain({ imagenes: () => [{ id: 'a', t: t0 }], ir: () => new Uint8Array(1), rayos: () => [], calcular: async () => g.slice(), bulbo: () => (hay ? bulbo : null) });
  await r.refresh(now);
  let f = (await r.frames('lluvia')).frames[0];
  assert.deepEqual([f.v, f.tipos, r.tipo(f.id, -69, -48)], [1, undefined, null], 'sin modelos no se inventa');
  hay = true;
  await r.refresh(now + 60_000);
  for (let i = 0; i < 50 && !r.tipo(f.id, -69, -48); i++) await new Promise((ok) => setTimeout(ok, 20));
  f = (await r.frames('lluvia')).frames[0];
  assert.equal(f.v, 2);
  assert.ok(f.tipos!.every((z) => z[2] === 2));
  assert.equal(r.tipo(f.id, -69, -48), 'nieve');
  assert.equal(r.tipo(f.id, -60, -30), null, 'ahí no llueve');
  // -69, -48 a zoom 5.
  const x = Math.floor(((-69 + 180) / 360) * 32), y = Math.floor(((1 - Math.asinh(Math.tan((-48 * Math.PI) / 180)) / Math.PI) / 2) * 32);
  const con = decodePngRgba(r.tile('lluvia', f.id, 5, x, y, true, true).body!)!, sin = decodePngRgba(r.tile('lluvia', f.id, 5, x, y, true).body!)!;
  assert.deepEqual([con.height, sin.height], [512, 256]);
});
