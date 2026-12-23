import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consejosHtml, diaSevero, ingredientesHtml, riesgosDe, severasHtml, tiraHtml } from '../../src/inicio/severo.ts';
import { manchas, N, nivelEn, type Datos } from '../../src/inicio/riesgo-cuentas.ts';
import { CAPAS, partesDe, peligrosEn, tornadoPartes } from '../../shared/riesgo.ts';
import { severasDe, sondeoDe } from '../inicio.ts';
import { summaryPayload } from '../push/reglas.ts';
import { dayLevel, type ModelDay, type ModelsPointResponse } from '../../shared/modelos.ts';
import type { InicioResponse } from '../../shared/inicio.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';

const NOW = Date.parse('2026-12-22T19:00:00Z');
const dia = (o: Partial<ModelDay> = {}): ModelDay => ({ date: '2026-12-22', steps: 8, cape: 2500, ship: 1.5, shear: 25, shear01: 5, lr75: 7, pwat: 40, shearStorm: 25, windex: 50, tor: 2.4, capeStorm: 2500, tmax: 30, tmin: 20, peakHour: 17, gust: 10, fzl: 4000, precip: 10, ...o }) as ModelDay;
const seco = dia({ precip: 0, cape: 0, ship: 0, shearStorm: null, windex: null });

test('riesgos: el granizo no puede ser más probable que la tormenta', () => {
  // El tercero no da el índice de granizo y además no da tormenta.
  const g = riesgosDe([dia(), dia(), dia({ ship: null, shearStorm: null, windex: null, lr75: null, precip: 0 })])[0];
  assert.deepEqual([g.id, g.n, g.of, g.c], ['granizo', 2, 2, 2]);
  assert.match(g.texto, /como un huevo o más grande/);
  assert.equal(riesgosDe([dia(), dia()])[0].c, 3);
  assert.deepEqual(riesgosDe([seco, seco]).map((x) => x.c), [0, 0, 0, 0]);
  assert.match(riesgosDe([seco])[0].texto, /Sin tormentas/);
  assert.match(riesgosDe([dia({ precip: 40 }), dia({ precip: 5 })])[3].texto, /no se ponen de acuerdo/);
  // En palabras: ni centímetros, ni km/h, ni milímetros.
  for (const ds of [[dia(), dia()], [seco], [dia({ precip: 40 }), dia({ precip: 5 })]]) for (const x of riesgosDe(ds)) assert.doesNotMatch(x.nombre + x.texto + x.pal, /\d/);
});

test('tornado: hace falta tormenta e índice favorable, y se dice en palabras de ambiente', () => {
  const t = (...os: Partial<ModelDay>[]) => { const x = riesgosDe((os.length > 1 ? os : [os[0], os[0]]).map((o) => dia(o)), true)[3]; return [x.id, x.c, x.pal]; };
  assert.deepEqual(t({}), ['tornado', 2, 'Favorable']);
  assert.deepEqual(t({ tor: 3.5 }), ['tornado', 3, 'Muy favorable']);
  assert.deepEqual(t({ tor: 1.2 }), ['tornado', 1, 'Poco favorable']);
  assert.deepEqual(t({ tor: 0.9 }), ['tornado', 0, 'Sin señal']);
  // Acá muchos se dan con poca energía: no hace falta el ambiente de supercelda de los modelos.
  assert.deepEqual(t({ tor: 3.5, shearStorm: null, capeStorm: 500 }), ['tornado', 3, 'Muy favorable']);
  // Sin tormenta no hay tornado; «muy» solo si ningún modelo baja de favorable; el que no da el índice (ICON) no resta.
  assert.deepEqual(t({ tor: 3.5, precip: 0, capeStorm: 0 }), ['tornado', 0, 'Sin señal']);
  assert.deepEqual(t({ tor: 9 }, { tor: 0.5 }), ['tornado', 2, 'Favorable']);
  assert.deepEqual(t({ tor: 3.5 }, { tor: 3.5 }, { tor: null }), ['tornado', 3, 'Muy favorable']);
});

test('tornado por parte del día: vale el índice de esas horas, no el más alto del día', () => {
  const q = (mm: number, tor: number | null) => ({ mm, t: 25, cape: 1500, tor }), ds = [1, 2].map(() => dia({ tor: 4, partes: [q(0, 0), q(5, 1.3), q(8, 4), q(3, null)] }));
  assert.deepEqual(tornadoPartes(ds).map((x) => x && [x.c, x.r]), [[0, 0], [1, 1], [3, 5], null]);
  assert.equal(peligrosEn(ds, undefined, [1])!.tornado, 1);
  assert.equal(peligrosEn(ds, undefined, [2])!.tornado, 3);
});

test('el tornado está solo en su mapa: ni inicio, ni «Todo», ni nivel del día, ni avisos', async () => {
  const d = dia({ tor: 5, date: '2026-12-22' }), r = { models: [{ days: [d] }, { days: [d] }] } as unknown as ModelsPointResponse;
  const payload = summaryPayload(r, '2026-12-22', '/', 'Córdoba')!;
  for (const x of [tiraHtml(r, '2026-12-22'), diaSevero(r, ['2026-12-22'], 0, NOW), consejosHtml(r, '2026-12-22'), ingredientesHtml(r, '2026-12-22', null, NOW), payload.title, payload.body]) assert.doesNotMatch(x, /tornado/i);
  const flojo = { ship: 0.3, windex: 20, gust: 5 };
  assert.equal(dayLevel([dia({ ...flojo, tor: 5 })]).level, dayLevel([dia({ ...flojo, tor: 0 })]).level);
  const g = Object.fromEntries(CAPAS.map((k) => [k, new Uint8Array(N)])) as Datos['g'];
  g.tornado[7] = 3;
  const datos = { fecha: '', modelos: [], partes: [], g };
  assert.deepEqual([nivelEn(datos, 'todo', null, 7), nivelEn(datos, 'tornado', null, 7)], [0, 3]);
});

test('cómo se calcula: explica cada peligro y no afirma un porcentaje', async () => {
  const { comoHtml } = await import('../../src/inicio/como.ts');
  for (const x of ['SHIP', 'WINDEX', 'STP', 'CAPE', 'ECMWF', 'no oficial']) assert.ok(comoHtml().includes(x), x);
  assert.doesNotMatch(comoHtml(), /\d ?%|NaN|undefined/);
});

test('por parte del día: lluvia y CAPE en la misma parte; sin el dato, null', () => {
  const q = (mm: number, cape: number | null) => ({ mm, t: 20, cape });
  const r = partesDe([dia({ partes: [q(0, 2000), q(5, 0), q(5, 2000), q(5, null)] }), dia({ partes: [q(0, 0), q(0, 0), q(3, 1500), q(5, null)] })]);
  assert.deepEqual(r.map((x) => x && x.c), [0, 0, 3, null]);
  assert.deepEqual(partesDe([dia()]), [null, null, null, null]);
});

test('la pestaña: sin modelos no dice que está tranquilo; consejos solo si puede haber tormenta', () => {
  assert.match(diaSevero(null, [], 0, NOW), /Cargando/);
  const r = (d: ModelDay) => ({ models: [{ days: [d] }] }) as unknown as ModelsPointResponse;
  assert.equal(consejosHtml(r(seco), '2026-12-22'), '');
  assert.match(consejosHtml(r(dia()), '2026-12-22'), /Guardá el auto/);
  assert.doesNotMatch(diaSevero(r(dia()), ['2026-12-22'], 0, NOW), /\d ?(%|cm|mm|km)|NaN|undefined/);
});

test('lo más fuerte ahora: ordena por peligro y deja afuera lo que no tiene rayos, es débil o está fuera de la zona', () => {
  const s = (id: number, o: object, pel: object | null) => ({ id, lon: -64, lat: -31, place: 'Colón, Córdoba', flashes10: 9, perMin: 5, pel: pel && { granizo: { c: 0, tam: 1 }, rafagas: { c: 0, kmh: null }, supercelda: { c: 0 }, altura: 14, ...pel }, ...o }) as unknown as SatStorm;
  const r = severasDe([
    s(1, {}, { rafagas: { c: 2, kmh: 95 } }), s(2, {}, { granizo: { c: 3, tam: 3 } }), s(3, { flashes10: 0 }, { granizo: { c: 3, tam: 3 } }),
    s(4, {}, { granizo: { c: 1, tam: 1 } }), s(5, {}, null), s(6, { place: null }, { granizo: { c: 3, tam: 2 } }),
  ], -64.2, -31.4, () => null);
  assert.deepEqual([r.n, r.lista.map((x) => x.id)], [2, [2, 1]]);
  const h = severasHtml({ severas: { hora: new Date(NOW).toISOString(), ...r } } as InicioResponse, NOW, 1);
  assert.match(h, /2 tormentas podrían ser severas/);
  assert.match(h, /granizo alta/);
  assert.doesNotMatch(h, /cm|km\/h/);
  assert.match(severasHtml({ severas: null } as InicioResponse, NOW, null), /Sin una imagen reciente/);
});

test('sondeo cercano', () => {
  const e = (nombre: string, lat: number, t: string) => ({ nombre, lat, lon: -64.2, sondeos: [{ t, cape: 900 }] });
  const d = { estaciones: [e('Viejo', -31.3, '2026-12-20T12:00:00Z'), e('Córdoba', -31.6, '2026-12-22T12:00:00Z')] } as never;
  assert.equal(sondeoDe(d, -64.2, -31.4, NOW)!.nombre, 'Córdoba');
  assert.equal(sondeoDe(d, -64.2, -45, NOW), null);
});

test('mapa de riesgo: la grilla dice lo mismo que el punto, y las zonas salen de ella', async () => {
  const { calcularRiesgo } = await import('../riesgo.ts');
  const { cellOf } = await import('../providers/modelos/region.ts');
  const { casilla, dichoZona, leer, nombreZona, nivelEn, resumenZonas, zonasDe } = await import('../../src/inicio/riesgo-cuentas.ts');
  const { ZONAS, ZONAS_EN } = await import('../../src/inicio/zonas.ts');
  const cba: number[] = [];
  const z = zonasDe(ZONAS_EN), iCba = ZONAS.indexOf('Córdoba') + 1;
  assert.equal(z[casilla(-64.2, -31.4)], iCba);
  assert.equal(z[casilla(-58.4, -34.6)], ZONAS.indexOf('Buenos Aires') + 1);
  assert.equal(z[casilla(-56.2, -34)], ZONAS.indexOf('Uruguay') + 1);
  assert.equal(z[casilla(-50, -40)], 0);
  // Tormenta en el norte de Córdoba, de tarde, según los tres; en el resto no llueve.
  const q = (cape: number) => ({ mm: 3, t: 20, cape });
  for (let lon = -66; lon <= -62; lon += 0.25) for (let lat = -31; lat <= -29.5; lat += 0.25) cba.push(cellOf(lon, lat));
  const con = dia({ partes: [q(0), q(0), q(2500), q(0)] });
  const d = leer(await calcularRiesgo({ dia: () => ({ modelos: [], en: (c: number) => (cba.includes(c) ? [con, con, con] : [seco, seco, seco]), llueve: () => true }) }, '2026-12-22'));
  const k = casilla(-64, -30.5);
  assert.deepEqual([nivelEn(d, 'granizo', null, k), nivelEn(d, 'granizo', 1, k), nivelEn(d, 'granizo', 2, k), nivelEn(d, 'lluvia', null, k)], [5, 0, 5, 0]);
  assert.equal(nivelEn(d, 'todo', null, casilla(-60, -36)), 0);
  const c = resumenZonas(d, 'todo', null, z, ZONAS).find((x) => x.nombre === 'Córdoba')!;
  assert.equal(nombreZona(c), 'Norte de Córdoba');
  assert.equal(c.c, 5);
  assert.match(dichoZona(c), /^granizo grande/);
  assert.deepEqual(resumenZonas(d, 'todo', 0, z, ZONAS), []);
  // Las manchas caen donde está el dato, y a la madrugada no hay ninguna.
  const m = manchas(d, 'todo', null).features.filter((f) => (f.geometry as GeoJSON.MultiPolygon).coordinates.length).at(-1)!, ps = (m.geometry as GeoJSON.MultiPolygon).coordinates.flat(2);
  assert.equal(m.properties!.c, 5);
  assert.ok(ps.length > 10 && ps.every(([lon, lat]) => lon > -66.6 && lon < -61.4 && lat > -31.6 && lat < -28.9));
  assert.ok(manchas(d, 'todo', 0).features.every((f) => !(f.geometry as GeoJSON.MultiPolygon).coordinates.length));
  assert.doesNotMatch(dichoZona(c), /\d/);
});

test('fuentes de los mapas: están todos los mapas, con enlaces y sin repetir ninguna en un mismo mapa', async () => {
  const { fuentesHtml } = await import('../../src/inicio/fuentes-mapas.ts');
  const h = fuentesHtml(), partes = h.split('<details').slice(1);
  assert.deepEqual(partes.map((x) => /data-fq="(\w+)"/.exec(x)?.[1]), ['todo', 'granizo', 'rafagas', 'supercelda', 'tornado', 'lluvia', 'potencial', undefined]);
  for (const x of partes) { const u = [...x.matchAll(/href="(https:[^"]+)"/g)].map((m) => m[1]); assert.ok(u.length > 1); assert.equal(new Set(u).size, u.length); }
  assert.doesNotMatch(h, /undefined/);
});

test('seis niveles: juntan acuerdo y fuerza, y «extremo» pide las dos cosas', async () => {
  const { gradoDe, gradoTornado, GRADO_TEXT } = await import('../../shared/modelos.ts');
  const { gradosVivos } = await import('../../shared/peligros.ts');
  const g = (n: number, o: Partial<ModelDay>) => { const s = dia({ ship: 0.1, ...o }); return riesgosDe([s, s, dia({ ship: 0.1 })].slice(0, n))[0].r; };
  assert.deepEqual([g(2, { ship: 0.6 }), g(2, { ship: 1.1 }), g(2, { ship: 1.6 }), g(2, { ship: 3 })], [3, 4, 5, 6]);
  assert.equal(riesgosDe([dia({ ship: 9 }), dia({ ship: 0 })])[0].r <= 3, true, 'uno solo no pasa de medio');
  for (const c of [1, 2, 3]) for (const f of [1, 2, 3]) { assert.ok(gradoDe(c, f) >= gradoDe(c, f - 1)); if (c > 1) assert.ok(gradoDe(c, f) > gradoDe(c - 1, f)); }
  assert.deepEqual([gradoDe(0, 3), gradoDe(3, 3), gradoDe(2, 3), Object.keys(GRADO_TEXT).length], [0, 6, 4, 7]);
  assert.deepEqual([gradoTornado([9, 9], 3), gradoTornado([9, 9], 1), gradoTornado([9, 1], 3), gradoTornado([], 3)], [6, 2, 3, 0]);
  assert.equal(gradosVivos({ granizo: { c: 2, tam: 1 }, rafagas: { c: 0, kmh: null }, supercelda: { c: 0 }, altura: null, ve: [], modelos: [] }, 3).granizo, 4, 'severa: alto como mínimo');
  // La tormenta que ya está: si es probable, de «alto» para arriba; «extremo», solo severa.
  const p = { granizo: { c: 3, tam: 3 }, cm: 8, rafagas: { c: 3, kmh: null }, supercelda: { c: 1 }, altura: null, ve: [], modelos: [] } as Parameters<typeof gradosVivos>[0];
  assert.deepEqual([gradosVivos(p, 3), gradosVivos(p, 2).granizo], [{ granizo: 6, rafagas: 5, supercelda: 3, lluvia: 0 }, 5]);
});
