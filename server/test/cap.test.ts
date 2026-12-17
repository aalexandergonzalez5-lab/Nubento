import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixMislabeledUtc, headlineLevel, parseCap, parseCapCircle, parseCapPolygon, parseRss, parseFeedIndex, isAcpLink, isCapLink, severityToLevel } from '../providers/smn/cap.ts';
import { SmnFeed, SMN_FEEDS, sslFallback, dedupeFeatures, duplicatedGroups, capGroup } from '../providers/smn/index.ts';
import { fixtureFetcher } from './fixture-fetcher.ts';

const fx = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures', f), 'utf8');

test('RSS real de alertas: ítems con link a CAP', () => {
  const rss = parseRss(fx('real-alertas-rss.xml'));
  assert.equal(rss.items.length, 3);
  assert.ok(rss.items.every((i) => isCapLink(i.link)));
  assert.equal(rss.items[0].title, 'Tormentas');
});

test('RSS real de ACP sin avisos: ítem de relleno sin CAP', () => {
  const rss = parseRss(fx('real-acp-rss-vacio.xml'));
  assert.equal(rss.items.length, 1);
  assert.equal(isCapLink(rss.items[0].link), false);
  assert.match(rss.items[0].description, /No se han emitido/);
});

test('CAP real de alerta: campos, entidades y polígono lon/lat', () => {
  const cap = parseCap(fx('real-alerta-cap.xml'), 'u', 'alerta');
  assert.equal(cap.msgType, 'Update');
  assert.equal(cap.references[0], 'urn:oid:2.49.0.1.32.0.2026.12.15.21.10.22');
  assert.equal(cap.features.length, 1);
  const f = cap.features[0];
  assert.equal(f.properties.level, 'amarillo');
  assert.match(f.properties.description, /^El área será afectada/); // &#xE1; decodificado
  assert.equal(f.properties.onset, '2026-12-17T21:00:00-03:00');
  assert.equal(f.geometry?.type, 'Polygon');
  const ring = f.geometry!.coordinates[0] as number[][];
  assert.deepEqual(ring[0], [-56.8, -37.04]); // [lon, lat]
  assert.deepEqual(ring[0], ring[ring.length - 1]);
});

test('polígonos y círculos CAP', () => {
  assert.equal(parseCapPolygon('1,2 3,4'), null);
  assert.equal(parseCapPolygon('-34,-58 -35,-58 -35,-59')!.length, 4); // se cierra
  assert.equal(parseCapPolygon('foo'), null);
  const c = parseCapCircle('-31.42,-64.18 25')!;
  assert.equal(c.length, 33);
  assert.ok(Math.abs(c[0][0] - (-64.18 + 25 / (111.32 * Math.cos((-31.42 * Math.PI) / 180)))) < 1e-4);
});

test('severidad → nivel', () => {
  assert.equal(severityToLevel('Moderate'), 'amarillo');
  assert.equal(severityToLevel('Severe'), 'naranja');
  assert.equal(severityToLevel('Extreme'), 'rojo');
  assert.equal(severityToLevel(''), 'desconocido');
});

test('feed ACP con fixture: polígono + círculo → MultiPolygon vigente', async () => {
  const feed = new SmnFeed(SMN_FEEDS.find((f) => f.kind === 'acp')!, fixtureFetcher('acp', async () => { throw new Error('sin red'); }));
  await feed.refresh();
  assert.equal(feed.status.ok, true);
  assert.equal(feed.features.length, 1);
  const p = feed.features[0];
  assert.equal(p.properties.kind, 'acp');
  assert.equal(p.properties.level, 'naranja');
  assert.equal(p.geometry?.type, 'MultiPolygon');
  assert.ok(Date.parse(p.properties.expires!) > Date.now());
});

test('feed caído conserva el último snapshot', async () => {
  let fail = false;
  const base = fixtureFetcher('acp', async () => { throw new Error('x'); });
  const feed = new SmnFeed(SMN_FEEDS.find((f) => f.kind === 'acp')!, (u) => (fail ? Promise.reject(new Error('caído')) : base(u)));
  await feed.refresh();
  fail = true;
  await feed.refresh();
  assert.equal(feed.status.ok, false);
  assert.equal(feed.features.length, 1);
});

const capXml = (id: string) =>
  `<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>${id}</identifier><sent>2026-01-01T00:00:00-03:00</sent><status>Actual</status><msgType>Alert</msgType><info><language>es-AR</language><event>E</event><severity>Moderate</severity><area><areaDesc/><polygon>-34,-58 -35,-58 -35,-59 -34,-58</polygon></area></info></alert>`;

test('CAP en otro servidor del SMN (www3, 17/12/2026): si no responde se usa ssl.smn.gob.ar', async () => {
  let sslUp = true;
  const feed = new SmnFeed({ ...SMN_FEEDS[1], url: 'rss' }, async (u) => {
    if (u === 'rss') return `<rss><channel><item><link>https://www3.smn.gob.ar/x/a.xml</link></item></channel></rss>`;
    if (u.startsWith('https://www3.')) throw new Error('fetch failed');
    if (u === 'https://ssl.smn.gob.ar/x/a.xml' && sslUp) return capXml('A');
    throw new Error('caído');
  });
  assert.equal(sslFallback('https://www3.smn.gob.ar/x/a.xml'), 'https://ssl.smn.gob.ar/x/a.xml');
  assert.equal(sslFallback('https://ssl.smn.gob.ar/x/a.xml'), null);
  assert.equal(sslFallback('https://example.com/x/a.xml'), null);
  await feed.refresh();
  assert.equal(feed.features.length, 1);
  assert.equal(feed.status.ok, true);
  // Mismo archivo: sale de la caché (por ruta) sin volver a bajarlo.
  sslUp = false;
  await feed.refresh();
  assert.equal(feed.features.length, 1);
});

test('si no se puede leer ningún CAP, se conservan las alertas anteriores', async () => {
  let n = 'a';
  const feed = new SmnFeed({ ...SMN_FEEDS[1], url: 'rss' }, async (u) => {
    if (u === 'rss') return `<rss><channel><item><link>https://ssl.smn.gob.ar/x/${n}.xml</link></item></channel></rss>`;
    if (u.endsWith('/a.xml')) return capXml('A');
    throw new Error('caído');
  });
  await feed.refresh();
  n = 'b';
  await feed.refresh();
  assert.equal(feed.status.ok, false);
  assert.deepEqual(feed.features.map((f) => f.properties.capId), ['A']);
});

test('Update que referencia a otro mensaje presente lo reemplaza; Cancel se descarta', async () => {
  const mk = (id: string, ref: string, type: string) =>
    `<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>${id}</identifier><sent>2026-01-01T00:00:00-03:00</sent><status>Actual</status><msgType>${type}</msgType>${ref ? `<references>s,${ref},2026-01-01T00:00:00-03:00</references>` : ''}<info><language>es-AR</language><event>E</event><severity>Moderate</severity><area><areaDesc/><polygon>-34,-58 -35,-58 -35,-59 -34,-58</polygon></area></info></alert>`;
  const files: Record<string, string> = {
    rss: `<rss><channel><item><link>https://ssl.smn.gob.ar/x/a.xml</link></item><item><link>https://ssl.smn.gob.ar/x/b.xml</link></item><item><link>https://ssl.smn.gob.ar/x/c.xml</link></item></channel></rss>`,
    'https://ssl.smn.gob.ar/x/a.xml': mk('A', '', 'Alert'),
    'https://ssl.smn.gob.ar/x/b.xml': mk('B', 'A', 'Update'),
    'https://ssl.smn.gob.ar/x/c.xml': mk('C', '', 'Cancel'),
  };
  const feed = new SmnFeed({ ...SMN_FEEDS[1], url: 'rss' }, async (u) => files[u]);
  await feed.refresh();
  assert.deepEqual(feed.features.map((f) => f.properties.capId), ['B']);
});

test('índice en HTML (cambio del SMN del 16/12/2026): se extraen los 140 CAP', () => {
  const idx = parseFeedIndex(fx('real-alertas-html-2026-12-16.html'));
  assert.equal(idx.format, 'html');
  assert.equal(idx.items.length, 140);
  assert.ok(idx.items.every((i) => i.link.startsWith('https://ssl.smn.gob.ar/feeds/CAP/xml_generados/')));
});

test('índice RSS sigue funcionando y solo se siguen enlaces de smn.gob.ar', () => {
  assert.equal(parseFeedIndex(fx('real-alertas-rss.xml')).format, 'rss');
  assert.equal(isCapLink('https://evil.example/CAP.xml'), false);
  assert.equal(isCapLink('https://ssl.smn.gob.ar.evil.example/a.xml'), false);
  assert.equal(isCapLink('https://ssl.smn.gob.ar/feeds/CAP/a.xml'), true);
  assert.throws(() => parseFeedIndex('<!DOCTYPE html><html><body>Error 502</body></html>'));
});

test('ACP real (16/12/2026): naranja, inmediato, observado, sin onset y con zonas oficiales', () => {
  const cap = parseCap(fx('real-acp-cap-2026-12-16-2127.xml'), 'u', 'acp');
  assert.equal(cap.msgType, 'Alert');
  assert.equal(cap.features.length, 1);
  const p = cap.features[0].properties;
  assert.equal(p.kind, 'acp');
  assert.equal(p.level, 'naranja'); // el headline dice "AVISO NARANJA" y severity=Severe
  assert.match(p.headline, /AVISO NARANJA/);
  assert.equal(p.urgency, 'Immediate');
  assert.equal(p.certainty, 'Observed');
  assert.equal(p.onset, null);
  assert.equal(Date.parse(p.expires!) - Date.parse(p.sent), 2 * 3600_000);
  assert.equal(p.areaNameSource, 'smn');
  assert.match(p.areaName, /RIVADAVIA - SAN CARLOS - SANTA ROSA/);
  // CAP: "lat,lon" → GeoJSON [lon, lat]
  const g = cap.features[0].geometry!;
  const ring = g.type === 'Polygon' ? (g.coordinates as number[][][])[0] : (g.coordinates as number[][][][])[0][0];
  assert.deepEqual(ring[0], [-68.75, -33.56]);
});

test('el índice de alertas también lista los ACP: el feed de alertas no los duplica', async () => {
  const idx = parseFeedIndex(fx('real-alertas-rss-con-acp-2026-12-16.xml'));
  const acpLinks = idx.items.filter((i) => isAcpLink(i.link)).map((i) => i.link);
  assert.deepEqual(acpLinks.sort(), [
    'https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/2026_12_16_2127_cap_es.xml',
    'https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/2026_12_16_2144_cap_es.xml',
  ]);
  const files: Record<string, string> = {
    idx: fx('real-alertas-rss-con-acp-2026-12-16.xml'),
    [acpLinks[0]]: fx('real-acp-cap-2026-12-16-2127.xml'),
    [acpLinks[1]]: fx('real-acp-cap-2026-12-16-2144.xml'),
  };
  const asked: string[] = [];
  const feed = new SmnFeed({ ...SMN_FEEDS.find((f) => f.kind === 'alerta')!, url: 'idx' }, async (u) => {
    asked.push(u);
    if (files[u]) return files[u];
    throw new Error('sin fixture'); // los CAP de alertas no importan acá
  });
  await feed.refresh();
  assert.equal(asked.some((u) => isAcpLink(u)), false, 'no pide los ACP');
  assert.equal(feed.features.some((f) => f.properties.kind === 'acp' || isAcpLink(f.properties.sourceUrl)), false);
});

test('ACP: horas en UTC rotuladas -03:00 → se corrigen con la hora del índice', () => {
  // real-acp-rss-2026-12-16.xml se armó el 16/12 a las 22:00:01 GMT y lista el ACP "21:27-03:00" (= 00:27 UTC del 17,
  // posterior al índice: imposible). Leído como UTC, 21:27 UTC = 18:27 en Argentina.
  const ref = Date.parse('Wed, 16 Dec 2026 22:00:01 GMT');
  const cap = fixMislabeledUtc(parseCap(fx('real-acp-cap-2026-12-16-2127.xml'), 'u', 'acp'), ref);
  const p = cap.features[0].properties;
  assert.equal(p.timeFixed, true);
  assert.equal(p.sent, '2026-12-16T21:27:00.000Z');
  assert.equal(p.expires, '2026-12-16T23:27:00.000Z');
  assert.ok(Date.parse(p.sent) <= ref);
});

test('fixMislabeledUtc no toca horas que ya cierran (alertas, o si el SMN lo arregla)', () => {
  const alerta = parseCap(fx('real-alerta-cap.xml'), 'u', 'alerta');
  const sent = alerta.features[0].properties.sent;
  const out = fixMislabeledUtc(alerta, Date.parse(sent) + 5 * 60_000);
  assert.equal(out.features[0].properties.sent, sent);
  assert.equal(out.features[0].properties.timeFixed, undefined);
  // Una emisión 10 h en el futuro no es este error: no se corrige.
  const raro = fixMislabeledUtc(parseCap(fx('real-acp-cap-2026-12-16-2127.xml'), 'u', 'acp'), Date.parse('2026-12-16T14:00:00Z'));
  assert.equal(raro.features[0].properties.timeFixed, undefined);
});

test('headlineLevel: el color escrito por el SMN', () => {
  assert.equal(headlineLevel('AVISO NARANJA POR TORMENTAS FUERTES CON RAFAGAS'), 'naranja');
  assert.equal(headlineLevel('AVISO ROJO POR TORMENTAS SEVERAS'), 'rojo');
  assert.equal(headlineLevel('Tormentas'), null);
});

test('alertas repetidas por el SMN (mismo polígono, horario y nivel en dos archivos): queda una', () => {
  const xml = readFileSync(new URL('./fixtures/real-alerta-cap.xml', import.meta.url), 'utf8');
  const a = parseCap(xml, 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/CAP_1_Tormenta_Llanura_alertas_alertas_1.xml', 'alerta').features;
  const b = parseCap(xml, 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/CAP_1_Tormenta_Patagonia_alertas_alertas_1.xml', 'alerta').features;
  assert.equal(dedupeFeatures([...a, ...b]).length, a.length);
});

test('detecta un grupo del SMN publicado con el contenido de otro (17/12/2026: Patagonia = Llanura)', () => {
  const xml = readFileSync(new URL('./fixtures/real-alerta-cap.xml', import.meta.url), 'utf8');
  const L = 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/CAP_20261217093143_Tormenta_Llanura_alertas_alertas_1.xml';
  const P = 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/CAP_20261217093144_Tormenta_Patagonia_alertas_alertas_1.xml';
  const N = 'https://ssl.smn.gob.ar/feeds/CAP/xml_generados/CAP_20261217093129_Nevada_Cordillera_alertas_alertas_1.xml';
  assert.equal(capGroup(P), 'Tormenta_Patagonia');
  const f = parseCap(xml, L, 'alerta').features;
  const msg = duplicatedGroups([{ link: L, features: f }, { link: P, features: parseCap(xml, P, 'alerta').features }]);
  assert.match(msg ?? '', /"Tormenta_Patagonia" vino con los mismos 1 avisos que "Tormenta_Llanura"/);
  // Grupos con contenido distinto: nada que avisar.
  const otro = parseCap(xml, N, 'alerta').features.map((x) => ({ ...x, properties: { ...x.properties, event: 'Nevadas' } }));
  assert.equal(duplicatedGroups([{ link: L, features: f }, { link: N, features: otro }]), null);
});
