import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WarningFeature } from '../../shared/warnings.ts';
import { acpDepartments, acpRelations, acpType, activeAt, dayOptions, dayStartOf, onDay, endMs, formatAreaDesc, groupWarnings, inText, olderAcpIds, maxLevel, rangeText, shortWhen, timeOptions, warningsAtPoint } from './logic.ts';

const sq = (lon: number, lat: number, d = 1) => [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]];
const mk = (id: string, level: any, onset: string | null, expires: string | null, coords = sq(-60, -35), kind: any = 'alerta'): WarningFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: coords },
  properties: { id, capId: id, provider: 'SMN-AR', kind, event: 'Tormentas', headline: '', description: 'd', instruction: '', areaDesc: '', areaName: '', areaNameSource: 'ninguno', zones: [], severity: '', urgency: '', certainty: '', level, msgType: 'Alert', sent: '', onset, expires, web: null, sourceUrl: '' },
});

// 16/12/2026 16:30 hora argentina
const NOW = Date.parse('2026-12-16T16:30:00-03:00');

test('vigencia: onset incluido, expires excluido', () => {
  const f = mk('a', 'amarillo', '2026-12-16T15:00:00-03:00', '2026-12-17T02:59:59-03:00');
  assert.ok(activeAt(f, NOW));
  assert.ok(!activeAt(f, Date.parse('2026-12-17T02:59:59-03:00')));
  assert.ok(!activeAt(f, Date.parse('2026-12-16T14:59:59-03:00')));
});

test('opciones de tiempo: Ahora + inicios futuros ordenados y sin duplicados', () => {
  const fs = [
    mk('a', 'amarillo', '2026-12-17T15:00:00-03:00', null),
    mk('b', 'amarillo', '2026-12-16T21:00:00-03:00', null),
    mk('c', 'amarillo', '2026-12-17T15:00:00-03:00', null),
    mk('d', 'amarillo', '2026-12-16T09:00:00-03:00', null), // pasado
  ];
  assert.deepEqual(timeOptions(fs, NOW).map((o) => o.label), ['Ahora', 'Hoy 21:00', 'Mañana 15:00']);
});

test('etiquetas de día en hora argentina, cerca de medianoche UTC', () => {
  // 22:30 ART = 01:30 UTC del día siguiente: debe seguir siendo "hoy"
  assert.equal(shortWhen(Date.parse('2026-12-16T22:30:00-03:00'), NOW), 'Hoy 22:30');
  assert.equal(rangeText('2026-12-16T15:00:00-03:00', '2026-12-17T02:59:59-03:00', NOW), 'hoy 15:00 → mañana 02:59');
});

test('punto en polígono y multipolígono', () => {
  const a = mk('a', 'amarillo', null, null, sq(-60, -35));
  const b: WarningFeature = { ...mk('b', 'rojo', null, null), geometry: { type: 'MultiPolygon', coordinates: [sq(-70, -40), sq(-59.5, -34.5)] } };
  assert.deepEqual(warningsAtPoint([a, b], -59.2, -34.2).map((f) => f.properties.id), ['a', 'b']);
  assert.deepEqual(warningsAtPoint([a, b], -69.5, -39.5).map((f) => f.properties.id), ['b']);
  assert.deepEqual(warningsAtPoint([a, b], -50, -30), []);
  assert.equal(maxLevel([a, b]), 'rojo');
});

test('agrupado: ACP primero, luego por nivel; bbox combinado', () => {
  const g = groupWarnings([
    mk('1', 'amarillo', 'x', 'y', sq(-60, -35)),
    mk('2', 'amarillo', 'x', 'y', sq(-58, -33)),
    mk('3', 'naranja', 'x', 'y'),
    mk('4', 'naranja', 'x', 'y', sq(-60, -35), 'acp'),
  ]);
  assert.deepEqual(g.map((x) => [x.kind, x.level, x.features.length]), [['acp', 'naranja', 1], ['alerta', 'naranja', 1], ['alerta', 'amarillo', 2]]);
  assert.deepEqual(g[2].bbox, [-60, -35, -57, -32]);
});

test('formatAreaDesc: zona de ACP legible', () => {
  assert.deepEqual(formatAreaDesc('MENDOZA: LA PAZ - SAN RAFAEL. SAN LUIS: JUAN M.  DE PUEYRREDON.'), [
    'Mendoza: La Paz, San Rafael',
    'San Luis: Juan M. de Pueyrredon',
  ]);
  assert.deepEqual(formatAreaDesc('MENDOZA: LA PAZ - SAN RAFAEL - SANTA ROSA.'), ['Mendoza: La Paz, San Rafael, Santa Rosa']);
});

test('endMs redondea 02:59:59 a 03:00 y textos relativos', () => {
  assert.equal(new Date(endMs('2026-12-18T02:59:59-03:00')).toISOString(), '2026-12-18T06:00:00.000Z');
  assert.equal(inText(Date.parse('2026-12-17T01:00:00Z'), Date.parse('2026-12-17T00:22:00Z')), 'en 38 min');
  assert.equal(inText(Date.parse('2026-12-17T02:20:00Z'), Date.parse('2026-12-17T01:00:00Z')), 'en 1 h 20 min');
  assert.equal(acpType('TORMENTAS SEVERAS'), 'severas');
  assert.equal(acpType('TORMENTAS FUERTES'), 'fuertes');
});

test('olderAcpIds: el ACP más viejo superpuesto con uno nuevo', () => {
  const a = mk('a', 'naranja', null, null, sq(-68, -34, 2), 'acp');
  const b = mk('b', 'naranja', null, null, sq(-67, -34, 2), 'acp');
  const c = mk('c', 'naranja', null, null, sq(-60, -30, 1), 'acp');
  a.properties.sent = '2026-12-16T23:06:00Z';
  b.properties.sent = '2026-12-16T23:41:00Z';
  c.properties.sent = '2026-12-16T22:00:00Z';
  assert.deepEqual([...olderAcpIds([a, b, c])], ['a']);
});

test('acpRelations: por departamentos, no por caja', () => {
  const a = mk('a', 'naranja', null, null, sq(-68, -34, 2), 'acp');
  const b = mk('b', 'naranja', null, null, sq(-67, -34, 2), 'acp');
  a.properties.sent = '2026-12-17T00:40:00Z';
  b.properties.sent = '2026-12-17T01:14:00Z';
  a.properties.areaDesc = 'MENDOZA: LA PAZ. SAN LUIS: JUAN M.  DE PUEYRREDON.';
  b.properties.areaDesc = 'MENDOZA: GRAL ALVEAR. SAN LUIS: GDOR DUPUY - JUAN M.  DE PUEYRREDON.';
  assert.deepEqual(acpDepartments(b.properties.areaDesc), ['Mendoza|Gral Alvear', 'San Luis|Gdor Dupuy', 'San Luis|Juan M. de Pueyrredon']);
  const r = acpRelations([a, b]);
  assert.equal(r.size, 1);
  assert.deepEqual(r.get('a'), { replaced: false, shared: ['Juan M. de Pueyrredon'], newerSent: '2026-12-17T01:14:00Z' });
  // La Paz no está en el nuevo: el viejo no se atenúa en el mapa.
  assert.equal(olderAcpIds([a, b]).size, 0);
  b.properties.areaDesc = 'MENDOZA: LA PAZ - GRAL ALVEAR. SAN LUIS: JUAN M. DE PUEYRREDON.';
  assert.deepEqual([...olderAcpIds([a, b])], ['a']);
});

test('groupWarnings: una tarjeta por fenómeno y nivel, con sus horarios', () => {
  const a = mk('a', 'amarillo', '2026-12-16T21:00:00-03:00', '2026-12-17T02:59:59-03:00');
  const b = mk('b', 'amarillo', '2026-12-16T20:58:32-03:00', '2026-12-17T02:59:59-03:00');
  const c = mk('c', 'amarillo', '2026-12-17T15:00:00-03:00', '2026-12-17T20:59:59-03:00');
  const d = mk('d', 'naranja', '2026-12-17T15:00:00-03:00', '2026-12-17T20:59:59-03:00');
  const g = groupWarnings([a, b, c, d]);
  assert.equal(g.length, 2);
  assert.equal(g[0].level, 'naranja');
  const am = g[1];
  assert.equal(am.features.length, 3);
  // 20:58:32 y 21:00 son el mismo bloque.
  assert.equal(am.periods.length, 2);
  assert.equal(am.periods[0].features.length, 2);
  assert.equal(am.onset, '2026-12-16T20:58:32-03:00');
  assert.equal(am.expires, '2026-12-17T20:59:59-03:00');
});

test('por día: cada día de 00:00 a 24:00 hora argentina, desde hoy', () => {
  const a = mk('a', 'amarillo', '2026-12-16T21:00:00-03:00', '2026-12-17T02:59:59-03:00'); // mié noche → jue madrugada
  const b = mk('b', 'naranja', '2026-12-18T15:00:00-03:00', '2026-12-18T23:59:59-03:00'); // vie, termina a medianoche
  const c = mk('c', 'amarillo', '2026-12-16T09:00:00-03:00', '2026-12-16T14:59:59-03:00'); // ya terminó
  const opts = dayOptions([a, b, c], NOW);
  assert.deepEqual(opts.map((o) => o.label), ['Hoy mié 16', 'Mañana jue 17', 'Vie 18']);
  assert.equal(opts[0].t, dayStartOf(NOW));
  assert.equal(new Date(opts[0].t!).toISOString(), '2026-12-16T03:00:00.000Z');
  assert.ok(onDay(a, opts[0].t!, NOW) && onDay(a, opts[1].t!, NOW));
  assert.ok(!onDay(b, opts[1].t!, NOW) && onDay(b, opts[2].t!, NOW));
  assert.ok(!onDay(c, opts[0].t!, NOW));
});
