import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calm, check, distToHull, emptyMemory, stormsFor } from '../push/reglas.ts';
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
  assert.match(first[0].title, /ACP: Tormentas fuertes/);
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
  const file: TextFile = { persistente: true, donde: 'mem', read: async () => saved, write: async (t) => void (saved = t) };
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
