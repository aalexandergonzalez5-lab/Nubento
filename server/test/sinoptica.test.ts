import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bulboHumedo, centros, frentes, persistentes } from '../providers/sinoptica/carta.ts';
import { latDe, lineas, lonDe, N, NI, NJ } from '../providers/sinoptica/grilla.ts';
import { conNubes, Sinoptica } from '../providers/sinoptica/index.ts';
import type { Carta } from '../providers/sinoptica/datos.ts';
import { guiar, leerBoletin } from '../providers/sinoptica/oficial.ts';
import { thetaE } from '../providers/modelos/calc.ts';
import { cartaDe, distanciaA, enTuZona, HORA_MS, type CartaHora, type Frente } from '../../shared/sinoptica.ts';
import { cuandoCarta, textoZona } from '../../src/capas/sinoptica-layer.ts';

const campo = (f: (lon: number, lat: number) => number) => Float32Array.from({ length: N }, (_, c) => f(lonDe(c % NI), latDe(Math.floor(c / NI))));
/** Aire frío al oeste y cálido al este, con el cambio en 50° O; `u`: viento del oeste (m/s). */
const mundo = (u: number, suelo = 1000) => ({ tw: campo((lon) => 288 + 7 * Math.tanh((lon + 50) / 2)), u: campo(() => u), v: campo(() => 0), suelo: campo((lon) => (lon < -50.5 && lon > -56 ? suelo : 1000)) });

test('sinóptica: el frente sale en el borde cálido, y su tipo depende de hacia dónde empuja el aire', () => {
  for (const [u, k] of [[10, 'frio'], [-10, 'caliente'], [0, 'quieto']] as const) {
    const fs = frentes(mundo(u));
    assert.equal(fs.length, 1, k);
    assert.equal(fs[0].k, k);
    for (const [lon, lat] of fs[0].p) assert.ok(lon > -50 && lon < -47 && lat < -17 && lat > -64, `${lon},${lat}`);
    // El aire cálido (el este) queda a la izquierda: el recorrido va de norte a sur.
    assert.ok(fs[0].p[0][1] > fs[0].p.at(-1)![1]);
  }
});

test('sinóptica: sin contraste no hay frente, y el borde de la cordillera no es un frente', () => {
  assert.equal(frentes({ ...mundo(10), tw: campo((_, lat) => 290 + lat / 4) }).length, 0);
  assert.equal(frentes(mundo(10, 700)).length, 0);
});

test('sinóptica: centros de alta y baja', () => {
  const p = campo((lon, lat) => 1012 - 20 * Math.exp(-(((lon + 60) / 7) ** 2) - ((lat + 45) / 5) ** 2) + 14 * Math.exp(-(((lon + 85) / 8) ** 2) - ((lat + 32) / 6) ** 2));
  const cs = centros(p, campo(() => 1000));
  assert.deepEqual(cs.map((c) => c.k).sort(), ['A', 'B']);
  const b = cs.find((c) => c.k === 'B')!;
  assert.ok(Math.abs(b.lon + 60) < 1 && Math.abs(b.lat + 45) < 1 && b.hPa === 992, JSON.stringify(b));
});

test('sinóptica: bulbo húmedo potencial y líneas de igual valor', () => {
  // Aire saturado a 1000 hPa: el bulbo húmedo potencial es su propia temperatura.
  for (const t of [-20, 0, 12.3, 27]) {
    const es = 6.112 * Math.exp((17.67 * t) / (t + 243.5));
    assert.ok(Math.abs(bulboHumedo(thetaE(t + 273.15, (622 * es) / (1000 - es), 1000)) - 273.15 - t) < 0.05, String(t));
  }
  const l = lineas(Float32Array.from({ length: N }, (_, c) => Math.hypot((c % NI) - NI / 2, Math.floor(c / NI) - NJ / 2)), 20);
  assert.equal(l.length, 1);
  assert.deepEqual(l[0][0], l[0].at(-1));
  for (const [x, y] of l[0]) assert.ok(Math.abs(Math.hypot(x - NI / 2, y - NJ / 2) - 20) < 0.1);
});

const linea = (lon: number): Frente => ({ k: 'frio', p: [[lon, -30], [lon, -35], [lon, -40]] });
const hs = (...lons: (number | null)[]): CartaHora[] => lons.map((x, i) => ({ t: i * HORA_MS, frentes: x === null ? [] : [linea(x)], centros: [] }));

test('sinóptica: un frente de una hora suelta no se muestra', () => {
  assert.deepEqual(persistentes(hs(null, null, -60, null, null)).map((h) => h.frentes.length), [0, 0, 0, 0, 0]);
  assert.deepEqual(persistentes(hs(-61, -60.5, -60, -59.5, -59)).map((h) => h.frentes.length), [1, 1, 1, 1, 1]);
});

test('sinóptica: qué pasa en un lugar', () => {
  const d = distanciaA(linea(-60).p, -58, -35);
  assert.ok(Math.abs(d.km - 182) < 3 && Math.abs(d.rumbo - 270) < 2, JSON.stringify(d));
  const h = hs(-64, -62, -60, -58, -56), z = enTuZona(h, 0, -58, -35);
  assert.equal(z.cerca!.k, 'frio');
  assert.equal(z.pasa!.t, 3 * HORA_MS);
  assert.match(textoZona(h, 0, { lon: -58, lat: -35 }), /frente frío, a unos 550 km al oeste\. Pasaría un frente frío /);
  assert.match(textoZona(hs(-64, -64), 0, { lon: -58, lat: -35 }), /No se ve que pase/);
  assert.equal(cartaDe(h, 9 * HORA_MS), null);
  const now = Date.parse('2026-12-23T15:00:00Z');
  assert.equal(cuandoCarta(now + 3 * HORA_MS, now), 'hoy a las 15');
  assert.equal(cuandoCarta(now + 13 * HORA_MS, now), 'mañana a la 1');
  assert.equal(cuandoCarta(now + 48 * HORA_MS, now), 'el viernes a las 12');
});

test('sinóptica: nubes del satélite sobre el frente', () => {
  const p = linea(-60).p;
  assert.equal(conNubes(p, () => -50), 1);
  assert.equal(conNubes(p, () => 10), 0);
  assert.equal(conNubes(p, () => null), undefined);
});

test('sinóptica: la corrida nueva reemplaza lo que sigue y deja lo que ya pasó', async () => {
  const now = Date.parse('2026-12-23T09:00:00Z'), pedidos: string[] = [];
  const s = new Sinoptica(null, undefined, async (run, a, b) => {
    pedidos.push(`${run.toISOString().slice(8, 13)}+${a}-${b}`);
    return Array.from({ length: b - a + 1 }, (_, i): Carta => ({ hora: { t: run.getTime() + (a + i) * HORA_MS, frentes: [], centros: [{ k: 'A', lon: 0, lat: 0, hPa: run.getUTCHours() }] }, lineas: { isobaras: [], chorro: [] } }));
  }, { text: async (u) => (u.includes('20261223/00z') || u.includes('20261222') ? '' : null), bytes: async () => new Uint8Array() });
  assert.equal(s.ver(now, null), null);
  await s.refresh(now);
  assert.deepEqual(pedidos, ['22T00+0-12', '22T12+0-12', '23T00+0-72']);
  const r = s.ver(now, null)!;
  assert.equal(r.horas.length, 73);
  assert.equal(r.horas.find((h) => h.t === Date.parse('2026-12-23T00:00:00Z'))!.centros[0].hPa, 0);
  assert.equal(r.horas.find((h) => h.t === Date.parse('2026-12-22T23:00:00Z'))!.centros[0].hPa, 12);
  await s.refresh(now + HORA_MS);
  assert.equal(pedidos.length, 3);
  // Días sin poder bajar nada: mejor nada que una carta vieja.
  assert.equal(s.ver(now + 5 * 24 * HORA_MS, null), null);
});

const SMN = `WWST01 SABM 230000\n2 PARTE SINOPSIS GENERAL A LAS 21:00UTC
DEPRESION 999HPA 45S 50W MOV E WKN EXP 45S 40W EL 23/2100 EXTIENDE CFNT EN 44S
47W 40S 48W 37S 56W
ANTICICLON 1005HPA 50S 51W MOV E
DEPRESION 990HPA 48S 68W MOV SE DPN EXP 55S 62W EL 23/2100 EXTIENDE WFNT EN 47S
66W 45S 65W 41S 65W
SEA ICE AND TEMPANOS REPORT 221400 UTC\nCFNT EN 10S 20W 30S 40W`;
const AHORA = Date.UTC(2026, 11, 23, 4);

test('sinóptica: lee los frentes de los boletines del SMN y la Marina de Brasil', () => {
  assert.deepEqual(leerBoletin(SMN, 'SMN', AHORA), [
    { t: Date.UTC(2026, 11, 22, 21), de: 'SMN', k: 'frio', p: [[-47, -44], [-48, -40], [-56, -37]] },
    { t: Date.UTC(2026, 11, 22, 21), de: 'SMN', k: 'caliente', p: [[-66, -47], [-65, -45], [-65, -41]] },
  ]);
  const br = leerBoletin('PARTE DOIS - ANÁLISE DO TEMPO EM 190000: ALTA 1018 EM 29S032W. FRENTE FRIA EM 24S032W, 25S028W E 27S024W MOVENDO-SE PARA E/NE COM 5 NOS. FRENTE QUENTE EM 28S021W E 29S018W.', 'Marina de Brasil', AHORA);
  assert.deepEqual(br.map((g) => [g.k, g.p, g.t]), [['frio', [[-32, -24], [-28, -25], [-24, -27]], Date.UTC(2026, 11, 19)], ['caliente', [[-21, -28], [-18, -29]], Date.UTC(2026, 11, 19)]]);
  const g = leerBoletin('WEATHER ANALYSIS AT 220000: LOW 1010 AT 32S031W. FRONTOGENESIS AT 28S041W, 30S034W AND 32S031W MOVING', 'Marina de Brasil', AHORA);
  assert.deepEqual([g.length, g[0].k, g[0].p.length], [1, null, 3]);
  for (const x of ['', '<html>403</html>', 'WWST01 SABM 230000 SIN FRENTES']) assert.equal(leerBoletin(x, 'SMN', AHORA).length, 0);
});

test('sinóptica: el frente marcado manda sobre el del modelo y el viento lo mueve', () => {
  const m = mundo(10), c = { ...m, mar: m.suelo, chorro: m.u }, t0 = 1000 * HORA_MS;
  const hs: CartaHora[] = Array.from({ length: 31 }, (_, i) => ({ t: t0 + i * HORA_MS, frentes: [{ k: 'frio', p: [[-49, -25], [-49, -35], [-49, -45]] }], centros: [] }));
  // Lo marcaron de sur a norte, a las 3 h de la primera carta: queda con el aire cálido a la izquierda.
  const r = guiar(hs, () => c, [{ t: t0 + 3 * HORA_MS, de: 'SMN', k: 'frio', p: [[-50, -40], [-50, -30]] }]);
  const f = r[3].frentes;
  assert.deepEqual(f.map((x) => x.de), ['SMN'], 'el del modelo era el mismo');
  assert.ok(f[0].p[0][1] > f[0].p.at(-1)![1]);
  const lon = (i: number) => r[i].frentes[0].p[4][0];
  assert.ok(lon(3) < lon(6) && lon(0) < lon(3), 'avanza al este y para atrás estaba más al oeste');
  assert.equal(r[28].frentes[0].de, undefined, 'pasado un día ya no se usa');
  assert.equal(guiar(hs, () => c, []), hs);
});

test('sinóptica: pide el boletín solo cuando toca uno nuevo', async () => {
  let n = 0;
  const net = { text: async (u: string) => (u.includes('sabm') ? (n++, SMN) : u.endsWith('.index') ? 'x' : null), bytes: async () => new Uint8Array() } as never;
  const corridas: number[] = [];
  const s = new Sinoptica(null, () => {}, async (run, _d, _h, x) => (corridas.push(x.guias!.length), [{ hora: { t: run.getTime(), frentes: [], centros: [] }, lineas: { isobaras: [], chorro: [] } }]), net);
  await s.refresh(AHORA);
  const c = corridas.length;
  assert.deepEqual([n, corridas.at(-1)], [1, 2]);
  for (let k = 1; k < 30; k++) await s.refresh(AHORA + k * 10 * 60_000);
  assert.deepEqual([n, corridas.length], [1, c], 'hasta 13 h y media después del análisis no se vuelve a pedir');
});
