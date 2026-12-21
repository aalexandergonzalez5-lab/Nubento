import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calm, check, coresIn, distToHull, emptyMemory, quickRadarStorm, stormPayload, stormsFor } from '../push/reglas.ts';
import { PushService, validEndpoint } from '../push/index.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { TextFile } from '../github-file.ts';
import { DEFAULT_PUSH_PREFS } from '../../shared/avisos-push.ts';

const box = (lon: number, lat: number, d: number): [number, number][] => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d]];
const storm = (o: Partial<SatStorm>): SatStorm =>
  ({ id: 1, lon: -60, lat: -34, cx: -60, cy: -34, areaKm2: 2000, minC: -70, flashes10: 50, perMin: 5, rates: null, jump: null, jumpOk: true, ot: null, uv: null, mega: null, cool: null, motion: null, ageMin: 30, cape: null, place: null, hull: box(-60, -34, 0.1), signals: [], big: false, ...o }) as SatStorm;

test('distancia al borde de la nube: 0 adentro, ~km afuera', () => {
  assert.equal(distToHull(-60, -34, box(-60, -34, 0.1), -60, -34), 0);
  const d = distToHull(-59, -34, box(-60, -34, 0.1), -60, -34);
  assert.ok(d > 80 && d < 85, String(d));
});

test('tormenta que viene hacia el punto: llegada estimada', () => {
  // Nube a ~97 km al oeste moviéndose al este a 80 km/h → ~73 min.
  const s = storm({ cx: -61.1, cy: -34, lon: -61.1, hull: box(-61.1, -34, 0.05), motion: { kmh: 80, heading: 90 } });
  const h = stormsFor([s], -60, -34, 'todas');
  assert.equal(h.length, 1);
  assert.ok(h[0].eta! > 65 && h[0].eta! < 80, String(h[0].eta));
  // Si se aleja, no se avisa (está a más de 40 km).
  assert.equal(stormsFor([{ ...s, motion: { kmh: 60, heading: 270 } }], -60, -34, 'todas').length, 0);
  // Solo fuertes: sin señales no cuenta.
  assert.equal(stormsFor([s], -60, -34, 'fuertes').length, 0);
});

test('no repite avisos: tormenta, ACP y rayos con su «ya pasó»', () => {
  const mem = emptyMemory();
  const now = Date.parse('2026-12-18T18:00:00Z');
  const acp: WarningFeature = {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [box(-60, -34, 0.5).concat([[-60.5, -34.5]])] },
    properties: { id: 'a', capId: 'cap1', provider: 'SMN-AR', kind: 'acp', event: 'Tormentas fuertes', headline: '', description: 'Tormentas con granizo.', instruction: '', areaDesc: '', areaName: 'Rosario', areaNameSource: 'smn', zones: [], severity: 'Severe', urgency: '', certainty: '', level: 'naranja', msgType: 'Alert', sent: '2026-12-18T17:50:00Z', onset: '2026-12-18T17:50:00Z', expires: '2026-12-18T20:00:00Z', web: null, sourceUrl: '' },
  } as WarningFeature;
  const near = { latest: null, complete: true, nearest: { km: 8, minAgo: 1, lon: -60, lat: -34 }, within: { km: 16, n: 3, lastMin: 1 } };
  const x = { now, lon: -60, lat: -34, prefs: DEFAULT_PUSH_PREFS, features: [acp], storms: [storm({ signals: ['ot'] })], near, url: 'https://x' };
  const first = check(mem, x);
  assert.deepEqual(first.map((p) => p.tag.split('-')[0]), ['smn', 'tormenta', 'rayos']);
  assert.match(first[0].title, /ACP del SMN: tormentas fuertes/);
  assert.equal(calm('TORMENTAS FUERTES. CON GRANIZO'), 'Tormentas fuertes. Con granizo');
  assert.equal(check(mem, { ...x, now: now + 120_000 }).length, 0);
  // Suma una señal: se vuelve a avisar.
  assert.equal(check(mem, { ...x, now: now + 240_000, storms: [storm({ signals: ['ot', 'salto'] })] }).length, 1);
  // 30 min sin rayos cerca → «pasaron 30 min».
  const clear = check(mem, { ...x, now: now + 40 * 60_000, storms: [], near: { ...near, within: null } });
  assert.equal(clear.length, 1);
  assert.match(clear[0].title, /30 min/);
});

test('solo se manda a servicios de notificaciones conocidos', () => {
  assert.ok(validEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(validEndpoint('https://web.push.apple.com/xyz'));
  assert.ok(!validEndpoint('https://ejemplo.com/push'));
  assert.ok(!validEndpoint('http://fcm.googleapis.com/x'));
});

test('suscripciones: se guardan cifradas y se leen con el mismo secreto', async () => {
  let saved = null as string | null;
  const file: TextFile = { persistente: true, donde: 'mem', read: async () => saved, write: async (t) => void (saved = t),
    readBytes: async () => (saved === null ? null : Buffer.from(saved)), writeBytes: async (b) => void (saved = b.toString()) };
  const deps = { file, secret: 'secreto-de-prueba', url: 'https://x', features: () => [], storms: async () => null, near: async () => null };
  const a = new PushService(deps);
  const r = await a.subscribe({ sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'k', auth: 'a' } }, lon: -58.4567, lat: -34.6111 });
  assert.deepEqual(r, { ok: true, nuevo: true });
  await a.saveNow();
  assert.ok(saved !== null && !String(saved).includes('fcm') && !String(saved).includes('-34'));
  const b = new PushService(deps);
  await b.ready;
  assert.equal(b.count, 1);
  assert.equal(a.publicKey, b.publicKey);
  // Otro secreto no la puede leer.
  const c = new PushService({ ...deps, secret: 'otro' });
  await c.ready;
  assert.equal(c.count, 0);
  assert.deepEqual(await a.subscribe({ sub: { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'k', auth: 'a' } }, lon: 10, lat: 50 }), { error: 'Ese lugar está fuera de la zona que cubre Nubento' });
});

test('resumen de la mañana: una vez por día, solo con señales y de 8 a 12', async () => {
  const { summaryPayload, wantsSummary, check, emptyMemory } = await import('../push/reglas.ts');
  const { DEFAULT_PUSH_PREFS } = await import('../../shared/avisos-push.ts');
  const day = (o: Partial<import('../../shared/modelos.ts').ModelDay>) => ({ date: '2026-12-18', steps: 5, cape: 2500, ship: 0.5, shear: 12, shear01: 5, lr75: 6.5, pwat: 30, peakHour: 18, shearStorm: 12, windex: 30, tmax: 30, tmin: 20, gust: 15, precip: 0, fzl: 4000, ...o });
  const resp = (ds: ReturnType<typeof day>[]) => ({
    lon: -60, lat: -33, generatedAt: '',
    models: ds.map((d, i) => ({ id: (['ecmwf', 'gfs', 'icon'] as const)[i], name: ['ECMWF', 'GFS', 'ICON'][i], run: '', capeKind: 'MU' as const, days: [d], error: null })),
  });
  // Sin lluvia ni SHIP ni cortante: no se manda.
  assert.equal(summaryPayload(resp([day({}), day({}), day({})]), '2026-12-18', 'u'), null);
  // Lluvia con inestabilidad en un solo modelo: tampoco.
  assert.equal(summaryPayload(resp([day({ precip: 3 }), day({}), day({})]), '2026-12-18', 'u'), null);
  // En dos: sí.
  assert.match(summaryPayload(resp([day({ precip: 3 }), day({ precip: 8 }), day({})]), '2026-12-18', 'u')!.title, /tormentas posibles/);
  // SHIP > 1 sin lluvia en ningún modelo: no se avisa (los modelos no arman tormentas).
  assert.equal(summaryPayload(resp([day({ ship: 1.6 }), day({}), day({ ship: null })]), '2026-12-18', 'u'), null);
  // Con lluvia en uno y SHIP > 1: ambiente para tormentas fuertes.
  const p = summaryPayload(resp([day({ ship: 1.6, precip: 4 }), day({}), day({ ship: null })]), '2026-12-18', 'u')!;
  assert.match(p.title, /tormentas fuertes/);
  assert.match(p.body, /^Riesgos: tormentas \(baja\) · granizo grande \(media\)/);
  assert.match(p.body, /cerca de las 18 h/);
  assert.doesNotMatch(p.body, /Lluvia/);

  // 07:59 hora argentina: todavía no. 08:30: sí, una sola vez.
  const mem = emptyMemory();
  assert.equal(wantsSummary(mem, Date.parse('2026-12-18T10:59:00Z')), false);
  const at = Date.parse('2026-12-18T11:30:00Z');
  const base = { lon: -60, lat: -33, prefs: DEFAULT_PUSH_PREFS, features: [], storms: null, near: null, url: 'u' };
  const r = resp([day({ ship: 5, precip: 2 }), day({ precip: 2 }), day({})]);
  assert.equal(check(mem, { ...base, now: at, modelos: r }).length, 1);
  assert.equal(check(mem, { ...base, now: at + 600_000, modelos: r }).length, 0);
  assert.equal(wantsSummary(mem, Date.parse('2026-12-19T11:30:00Z')), true);
});

test('aviso de tormenta: datos observados del satélite y del radar, lo más peligroso arriba', () => {
  const s = storm({ cx: -60.5, cy: -34, lon: -60.5, hull: box(-60.5, -34, 0.1), motion: { kmh: 50, heading: 90 }, perMin: 12.4, signals: ['salto', 'ot'], ot: { n: 2, minC: -75, maxDiffK: 8 }, minC: -75 });
  const [h] = stormsFor([s], -60, -34, 'todas');
  const now = Date.parse('2026-12-18T18:00:00Z');
  const core = (lon: number, poh: number, mesh: number, time = '2026-12-18T17:55:00Z') => ({
    radar: 'RMA1', time,
    core: { lon, lat: -34, dbz: 45, maxDbz: 63, topM: 14200, topDbz: 30, hail: { poh, mesh, vild: 4, h45: 9000, h0: 4200, hm20: 7500, top: 14200 } },
  });
  // Uno adentro de la nube, uno lejos y uno viejo: solo cuenta el primero.
  const cs = coresIn(h, [core(-60.5, 0.85, 32), core(-58, 1, 80), core(-60.5, 1, 90, '2026-12-18T17:10:00Z')], now);
  assert.equal(cs.length, 1);
  const p = stormPayload(h, 'u', cs);
  assert.match(p.title, /^⛈️ Tormenta muy intensa a \d+ km al oeste · llega a tu zona ≈\d\d:\d\d$/);
  assert.match(p.body, /^⏱️ ~\d+ min · 🧊 granizo grande \(ping-pong\), prob\. alta · ⚡ rayos en aumento · 🌧️ lluvia fuerte · 💨 ráfagas\n/);
  assert.doesNotMatch(p.body, /dBZ|tope|°C/);
  assert.equal(p.body.split('\n').length, 2);
  assert.ok(p.important);
  // Sin radar: igual sale con lo del satélite.
  assert.doesNotMatch(stormPayload(h, 'u', []).body, /lluvia muy fuerte/);
});

test('aviso rápido: núcleo fuerte de radar + rayos cerca, sin rayos no avisa', () => {
  const now = Date.parse('2026-12-01T20:00:00Z');
  const core = { lon: -64.2, lat: -31.3, dbz: 50, maxDbz: 58, topM: 12000, topDbz: 30 } as never;
  const cores = [{ core, radar: 'RMA1', time: '2026-12-01T19:40:00Z' }];
  const near = { latest: null, complete: true, nearest: { km: 18, minAgo: 3, lon: -64.25, lat: -31.32 }, within: null };
  const base = { now, lon: -64.18, lat: -31.42, cores };
  assert.ok(quickRadarStorm({ ...base, near }));
  assert.equal(quickRadarStorm({ ...base, near: { ...near, nearest: null } }), null);
  const mem = emptyMemory();
  const out = check(mem, { ...base, near, prefs: { ...DEFAULT_PUSH_PREFS, rayos: false }, features: [], storms: [], url: 'x' });
  assert.ok(out.some((p) => p.title.includes('formándose')));
  assert.equal(check(mem, { ...base, near, prefs: { ...DEFAULT_PUSH_PREFS, rayos: false }, features: [], storms: [], url: 'x' }).length, 0);
});

test('seguimiento: avisa que llega solo si el camino de la tormenta pasa por tu zona', () => {
  // Tormenta a ~50 km al oeste yendo al este: llega.
  const s = storm({ cx: -60.55, cy: -34, lon: -60.55, hull: box(-60.55, -34, 0.05), areaKm2: 300, motion: { kmh: 60, heading: 90 } });
  const [a] = stormsFor([s], -60, -34, 'todas');
  assert.ok(a && a.eta !== null);
  // Misma tormenta, pero pasa 40 km al norte (va al este desde más arriba): no llega, y a más de 40 km no se avisa.
  const n = storm({ cx: -60.55, cy: -33.6, lon: -60.55, lat: -33.6, hull: box(-60.55, -33.6, 0.05), areaKm2: 300, motion: { kmh: 60, heading: 90 } });
  assert.equal(stormsFor([n], -60, -34, 'todas').length, 0);
  // Cerca (≈25 km) pero yendo hacia otro lado: avisa que está cerca y que no llega.
  const c = storm({ cx: -60.28, cy: -34, lon: -60.28, hull: box(-60.28, -34, 0.02), areaKm2: 50, motion: { kmh: 60, heading: 270 }, signals: ['salto'] });
  const [h] = stormsFor([c], -60, -34, 'todas');
  assert.equal(h.eta, null);
  assert.match(stormPayload(h, 'u').title, /no llega a tu zona/);
});
