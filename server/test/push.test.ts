import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calm, check, warningPayload, distToHull, emptyMemory, tormentaNaciente, amenazaDe, stormsFor, type CheckInput } from '../push/reglas.ts';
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

const T0 = Date.parse('2026-12-18T18:00:00Z');
const MIN = 60_000;
const cerca = { latest: null, complete: true, nearest: { km: 8, minAgo: 1, lon: -60, lat: -34 }, within: { km: 16, n: 3, lastMin: 1 } };
const lejos = { latest: null, complete: true, nearest: null, within: null };
/** Tormenta al oeste a `km` del borde, yendo hacia el punto a 60 km/h (o hacia donde se diga). */
const alOeste = (km: number, o: Partial<SatStorm> = {}) => {
  const cx = -60 - (km + 5) / 92.3;
  return storm({ cx, lon: cx, hull: box(cx, -34, 0.054), areaKm2: 100, motion: { kmh: 60, heading: 90 }, ...o });
};
/** Simula una vuelta cada 2 min y junta los avisos. */
function simular(hasta: number, f: (min: number) => Partial<CheckInput>, prefs = {}) {
  const mem = emptyMemory();
  const out: { min: number; title: string; body: string; silent?: boolean; tag: string }[] = [];
  for (let m = 0; m <= hasta; m += 2)
    for (const p of check(mem, { now: T0 + m * MIN, lon: -60, lat: -34, prefs: { ...DEFAULT_PUSH_PREFS, ...prefs }, features: [], storms: [], near: lejos, url: 'u', ...f(m) })) out.push({ min: m, ...p });
  return { out, mem };
}

test('una tormenta entera: viene, llega y pasó; aunque cambie de número y caigan rayos', () => {
  const { out } = simular(200, (m) => {
    const km = 70 - m;
    // El satélite le cambia el número cada 14 min; de los rayos cerca se encarga el mismo hilo.
    return { storms: km > -25 ? [alOeste(Math.max(km, -4), { id: Math.floor(m / 14) + 1 })] : [], near: km < 20 && km > -40 ? cerca : lejos };
  });
  assert.deepEqual(out.map((p) => p.title.replace(/\d\d:\d\d/g, 'H')), ['🌩️ Viene una tormenta · H a H', '🌩️ Ya llega: tormenta', '✅ La tormenta ya pasó']);
  assert.match(out[0].body, /^Con rayos\. A \d+ km al oeste\. Tocá para ver el detalle\.$/);
  assert.match(out[1].body, /^Con rayos\. /, 'el aviso nuevo tapa al anterior: los riesgos van de nuevo');
  assert.ok(out.every((p) => !p.body.includes('\n') && p.title.length <= 45 && p.body.length <= 130), 'texto corrido y corto');
  assert.deepEqual(out.map((p) => !!p.silent), [false, false, true]);
  assert.ok(out.every((p) => p.tag === 'tormenta'), 'cada aviso reemplaza al anterior');
});

test('se debilita o se desvía: un final sin sonido', () => {
  const debil = simular(90, (m) => ({ storms: m < 20 ? [alOeste(70 - m)] : [] })).out;
  assert.equal(debil.length, 2);
  assert.match(debil[0].title, /^🌩️ Viene una tormenta · /);
  assert.match(debil[1].title, /se debilitó/);
  const desvio = simular(90, (m) => ({ storms: [alOeste(70 - Math.min(m, 20), m < 20 ? {} : { motion: { kmh: 60, heading: 0 } })] })).out;
  assert.match(desvio[1].title, /se desvió/);
  assert.equal(desvio.length, 2);
  assert.ok(desvio[1].silent);
});

test('no molesta: cerca pero va para otro lado, rumbo de una sola imagen, rebrote y satélite caído', () => {
  assert.equal(simular(120, () => ({ storms: [alOeste(12, { motion: { kmh: 60, heading: 270 }, signals: ['ot', 'salto'] })] })).out.length, 0);
  assert.equal(simular(60, (m) => ({ storms: [alOeste(70, m < 6 ? {} : { motion: { kmh: 60, heading: 0 } })] })).out.length, 0);
  // Vuelve a los pocos minutos del final: no arranca de nuevo.
  const r = simular(80, (m) => ({ storms: m < 20 || m > 44 ? [alOeste(50)] : [] })).out;
  assert.equal(r.length, 2);
  // Sin datos del satélite no se dice que terminó.
  assert.equal(simular(120, (m) => ({ storms: m < 20 ? [alOeste(50)] : null })).out.length, 1);
  // Nube encima, sin rayos a menos de 25 km: no «llega».
  assert.equal(simular(60, () => ({ storms: [alOeste(-4, { motion: null })] })).out.length, 0);
});

test('si no es seguro que llegue lo dice, y si se debilita no avisa', () => {
  const v = (o: object) => ({ id: 1, clase: 0, eta: 35, km: 30, hacia: 270, rayosMin: 3, salto: false, granizo: { c: 0, tam: 1 }, rafagas: { c: 0, kmh: 50 }, supercelda: { c: 0 }, ...o }) as never;
  const de = (o: object) => simular(20, () => ({ storms: [alOeste(30)], vivo: () => v(o) })).out.map((p) => p.title.replace(/\d\d:\d\d/g, 'H'));
  assert.deepEqual(de({ firme: true }), ['🌩️ Viene una tormenta · H a H']);
  assert.deepEqual(de({ firme: false }), ['🌩️ Tormenta cerca, podría llegar']);
  assert.deepEqual(de({ firme: false, eta: 55 }), []);
  assert.deepEqual(de({ firme: false, baja: true }), []);
  assert.deepEqual(simular(20, () => ({ storms: [alOeste(30)], vivo: () => null })).out, [], 'la nube viene, los rayos no');
});

test('si se pone fuerte avisa una sola vez más', () => {
  const { out } = simular(40, (m) => ({ storms: [alOeste(80 - m, { signals: m < 14 ? [] : m % 4 ? ['ot', 'salto'] : ['ot'] })] }));
  assert.equal(out.length, 2);
  assert.match(out[1].title, /ahora es muy fuerte/);
});

test('ACP y tormenta a la vez: un solo aviso, con la hora de llegada', () => {
  const { out } = simular(20, () => ({ storms: [alOeste(25)], features: [aviso({})] }));
  assert.equal(out.length, 1);
  assert.match(out[0].title, /ACP del SMN/);
  assert.match(out[0].body, /\. Llegaría a tu zona de \d\d:\d\d a \d\d:\d\d$/);
});

test('rayo suelto: avisa si no hay tormenta en seguimiento, y no más de una vez cada 3 h', () => {
  const { out } = simular(170, (m) => ({ near: m % 60 < 20 ? cerca : lejos }));
  assert.deepEqual(out.map((p) => p.title), ['⚡ Rayo a 8 km de vos', '✅ 30 min sin rayos cerca']);
});

const aviso = (o: Partial<WarningFeature['properties']>): WarningFeature =>
  ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [box(-60, -34, 0.5).concat([[-60.5, -34.5]])] },
    properties: { id: 'a', capId: 'cap1', provider: 'SMN-AR', kind: 'acp', event: 'Tormentas fuertes', headline: '', description: 'Tormentas con granizo.', instruction: '', areaDesc: '', areaName: 'Rosario', areaNameSource: 'smn', zones: [], severity: 'Severe', urgency: '', certainty: '', level: 'naranja', msgType: 'Alert', sent: '2026-12-18T17:50:00Z', onset: '2026-12-18T17:50:00Z', expires: '2026-12-18T20:00:00Z', web: null, sourceUrl: '', ...o },
  }) as WarningFeature;

test('avisos oficiales: las actualizaciones no suenan, subir de nivel sí, y varias alertas van juntas', () => {
  const mem = emptyMemory();
  const va = (features: WarningFeature[], min: number) => check(mem, { now: T0 + min * MIN, lon: -60, lat: -34, prefs: DEFAULT_PUSH_PREFS, features, storms: [], near: lejos, url: 'u' });
  assert.match(va([aviso({})], 0)[0].title, /ACP del SMN: tormentas fuertes/);
  assert.equal(va([aviso({ capId: 'cap2', msgType: 'Update', expires: '2026-12-18T21:00:00Z' })], 60).length, 0, 'actualización');
  assert.equal(va([aviso({ capId: 'cap3', expires: '2026-12-18T22:00:00Z' })], 190).length, 0, 'ACP encadenado');
  assert.equal(va([aviso({ capId: 'cap4', event: 'TORMENTAS SEVERAS', expires: '2026-12-18T22:00:00Z' })], 200).length, 1, 'pasa a severo');
  const al = (id: string, event: string, level: 'amarillo' | 'naranja', expires = '2026-12-19T21:00:00Z') => aviso({ capId: id, kind: 'alerta', event, level, expires });
  const j = va([al('a1', 'Viento', 'amarillo'), al('a2', 'Tormentas', 'naranja'), al('a3', 'Lluvias', 'amarillo')], 210);
  assert.equal(j.length, 1);
  assert.match(j[0].title, /Alerta naranja del SMN: tormentas/);
  assert.match(j[0].body, /También: viento \(amarilla\), lluvias \(amarilla\)/);
  assert.equal(va([al('a4', 'Viento', 'amarillo'), al('a5', 'Tormentas', 'amarillo')], 500).length, 0, 'otra emisión igual o menor');
  assert.equal(va([al('a6', 'Viento', 'naranja')], 510).length, 1);
  assert.equal(calm('TORMENTAS FUERTES. CON GRANIZO'), 'Tormentas fuertes. Con granizo');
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
  assert.ok(saved !== null && !String(saved).includes('fcm.googleapis') && !String(saved).includes('-34.6'));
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
  // SHIP > 1 pero con tormenta en un solo modelo: tampoco.
  assert.equal(summaryPayload(resp([day({ ship: 1.6, precip: 4 }), day({}), day({ ship: null })]), '2026-12-18', 'u'), null);
  // Con tormenta en dos de tres y granizo en los dos: ambiente para tormentas fuertes.
  const p = summaryPayload(resp([day({ ship: 1.6, precip: 4 }), day({ ship: 1.4, precip: 3 }), day({ ship: null })]), '2026-12-18', 'u')!;
  assert.match(p.title, /tormentas fuertes/);
  // El granizo nunca sale más probable que la tormenta que lo trae.
  assert.match(p.body, /^Media probabilidad de tormentas y granizo\./);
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

test('aviso de tormenta: lo que se ve por satélite y la lluvia estimada, lo más peligroso arriba', () => {
  const s = storm({ cx: -60.5, cy: -34, lon: -60.5, hull: box(-60.5, -34, 0.1), motion: { kmh: 50, heading: 90 }, perMin: 12.4, signals: ['salto', 'ot'], ot: { n: 2, minC: -75, maxDiffK: 8 }, minC: -75 });
  const [h] = stormsFor([s], -60, -34, 'todas');
  const p = amenazaDe(h, 40);
  assert.match(p.donde, /^A \d+ km al oeste$/);
  // El satélite no ve el granizo: «posible», sin tamaño ni probabilidad.
  assert.equal(p.riesgos, '🧊 granizo · ⚡ rayos en aumento · 🌧️ lluvia fuerte · 💨 ráfagas');
  assert.ok(p.fuerte);
  // Con los peligros calculados: el tamaño en palabras, sin números; con probabilidad baja no se nombra.
  const pel = { granizo: { c: 3, tam: 2 }, rafagas: { c: 1, kmh: 80 }, supercelda: { c: 0 }, altura: 15, ve: [], modelos: [] } as never;
  assert.equal(amenazaDe({ ...h, s: { ...s, pel } }, 3).riesgos, '🧊 granizo · ⚡ rayos en aumento');
  assert.doesNotMatch(amenazaDe(h, 3).riesgos, /lluvia/);
  assert.doesNotMatch(amenazaDe(h).riesgos, /lluvia/);
});

test('aviso rápido: lluvia fuerte estimada + rayos pegados a ella; sin rayos no avisa', () => {
  const now = Date.parse('2026-12-01T20:00:00Z');
  const lluvia = { mmh: 22, lon: -64.2, lat: -31.3, km: 13 };
  const near = { latest: null, complete: true, nearest: { km: 12, minAgo: 3, lon: -64.25, lat: -31.32 }, within: null };
  const base = { now, lon: -64.18, lat: -31.42, lluvia };
  assert.ok(tormentaNaciente({ ...base, near }));
  assert.equal(tormentaNaciente({ ...base, near: { ...near, nearest: null } }), null);
  assert.equal(tormentaNaciente({ near, lluvia: { ...lluvia, mmh: 4 } }), null);
  const mem = emptyMemory(), x = { ...base, near, prefs: { ...DEFAULT_PUSH_PREFS, rayos: false }, features: [], storms: [], url: 'x' };
  const out = check(mem, x);
  assert.match(out[0].title, /Ya llega: tormenta/);
  assert.match(out[0].body, /\. A 13 km al norte/);
  assert.equal(check(mem, x).length, 0);
});

test('seguimiento: avisa que llega solo si el camino de la tormenta pasa por tu zona', () => {
  // Tormenta a ~50 km al oeste yendo al este: llega.
  const s = storm({ cx: -60.55, cy: -34, lon: -60.55, hull: box(-60.55, -34, 0.05), areaKm2: 300, motion: { kmh: 60, heading: 90 } });
  const [a] = stormsFor([s], -60, -34, 'todas');
  assert.ok(a && a.eta !== null);
  // Misma tormenta, pero pasa 40 km al norte (va al este desde más arriba): no llega, y a más de 40 km no se avisa.
  const n = storm({ cx: -60.55, cy: -33.6, lon: -60.55, lat: -33.6, hull: box(-60.55, -33.6, 0.05), areaKm2: 300, motion: { kmh: 60, heading: 90 } });
  assert.equal(stormsFor([n], -60, -34, 'todas').length, 0);
  // Cerca (≈25 km) pero yendo hacia otro lado: no se avisa.
  const c = storm({ cx: -60.28, cy: -34, lon: -60.28, hull: box(-60.28, -34, 0.02), areaKm2: 50, motion: { kmh: 60, heading: 270 }, signals: ['salto'] });
  assert.equal(stormsFor([c], -60, -34, 'todas').length, 0);
});

test('silenciar: no manda nada por 6 h, pero sigue la cuenta', async () => {
  const file: TextFile = { persistente: false, donde: 'mem', read: async () => null, write: async () => {}, readBytes: async () => null, writeBytes: async () => {} };
  let n = 0;
  const s = new PushService({ file, secret: 'x', url: 'https://x', features: () => [], storms: async () => [], near: async () => cerca, send: async () => (n++, { statusCode: 201 }) });
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
  await s.subscribe({ sub: { endpoint, keys: { p256dh: 'k', auth: 'a' } }, lon: -60, lat: -34 });
  assert.equal((await s.silence('https://fcm.googleapis.com/otro')).ok, false);
  assert.equal((await s.silence(endpoint, T0)).ok, true);
  await s.tick(T0 + MIN);
  assert.equal(n, 0);
  await s.subscribe({ sub: { endpoint: `${endpoint}2`, keys: { p256dh: 'k', auth: 'a' } }, lon: -60, lat: -34 });
  await s.tick(T0 + 2 * MIN);
  assert.equal(n, 1);
});

test('en la ruta: moverse un poco no repite los avisos, y un corte de red se reintenta', async () => {
  const file: TextFile = { persistente: false, donde: 'mem', read: async () => null, write: async () => {}, readBytes: async () => null, writeBytes: async () => {} };
  let n = 0, corte = true;
  const s = new PushService({ file, secret: 'x', url: 'https://x', features: () => [], storms: async () => [], near: async () => cerca, send: async () => {
    if (corte) {
      corte = false;
      throw new Error('se cortó');
    }
    return n++, { statusCode: 201 };
  } });
  const alta = (lon: number) => s.subscribe({ sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/ruta', keys: { p256dh: 'k', auth: 'a' } }, lon, lat: -34 });
  await alta(-60);
  await s.tick(T0);
  assert.equal(n, 1);
  await alta(-60.05);
  await s.tick(T0 + 2 * MIN);
  assert.equal(n, 1);
  await alta(-62);
  await s.tick(T0 + 4 * MIN);
  assert.equal(n, 2);
});

test('un ACP con muchos departamentos no llena la notificación', () => {
  const f = aviso({});
  const largo = { ...f, properties: { ...f.properties, areaName: 'SANTA FE: CASTELLANOS - GARAY - LA CAPITAL - LAS COLONIAS - SAN CRISTOBAL. ENTRE RIOS: LA PAZ.' } };
  assert.match(warningPayload(largo, false, 'u').body, /^Puede haber granizo\. Hasta las \d\d:\d\d, en tu zona\.$/);
});

test('bajo el borde de un sistema enorme con lo severo lejos: es «tormenta», sin granizo ni lluvia de la otra punta', () => {
  // El caso del 23/12/2026 en el AMBA: rayos sueltos y lluvia débil, con la parte severa en Santa Fe.
  const s = storm({ big: true, areaKm2: 613_000, perMin: 684, signals: ['ot', 'uv', 'salto'], ot: { n: 3, minC: -93, maxDiffK: 12 }, hull: box(-60, -32, 5) });
  const near = { latest: null, complete: true, nearest: { km: 20, minAgo: 6, lon: -60.2, lat: -34 }, within: null };
  const { out } = simular(10, () => ({ storms: [s], near, vivo: () => null, lluviaEn: () => 60 }));
  assert.equal(out.length, 1);
  assert.equal(out[0].title, '🌩️ Ya llega: tormenta');
  assert.match(out[0].body, /^Con rayos\. En tu zona\./);
  // Quien pidió solo las fuertes no la recibe; con una celda severa en camino, los dos.
  assert.equal(simular(10, () => ({ storms: [s], near, vivo: () => null }), { tormentas: 'fuertes' }).out.length, 0);
  const v = { id: 1, clase: 3, eta: 40, km: 45, hacia: 315, rayosMin: 50, salto: false, granizo: { c: 3, tam: 3 }, rafagas: { c: 2, kmh: 95 }, supercelda: { c: 2 } } as const;
  const sev = simular(10, () => ({ storms: [s], near, vivo: () => v }), { tormentas: 'fuertes' }).out;
  assert.match(sev[0].title, /^⛈️ Viene una tormenta severa · \d\d:\d\d a \d\d:\d\d$/);
  assert.match(sev[0].body, /^Alta probabilidad de granizo, media de ráfagas\. A 45 km al noroeste\. /);
});
