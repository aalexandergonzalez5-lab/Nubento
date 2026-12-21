import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { satTracks } from './seguimiento-sat.ts';

const storm = (o: Partial<SatStorm>): SatStorm => ({
  id: 1, lon: -56, lat: -33, cx: -56, cy: -33, areaKm2: 2000, minC: -65, flashes10: 50, perMin: 5, rates: null, jump: null, jumpOk: false,
  ot: null, uv: null, mega: null, cool: null, motion: { kmh: 60, heading: 90 }, ageMin: 30, cape: null, place: null, hull: [], signals: [], big: false, ...o,
});
const never = () => false;

test('va al este a 60 km/h: a los 60 min está ~60 km al este, con una marca cada 15 min', () => {
  const [t] = satTracks([storm({})], [], 0, 60, never);
  assert.equal(t.path.length, 4);
  const [lon, lat] = t.path[3];
  assert.ok(Math.abs((lon + 56) * 111.32 * Math.cos((33 * Math.PI) / 180) - 60) < 0.5);
  assert.ok(Math.abs(lat + 33) < 1e-6);
});

test('hacia el norte, la latitud sube', () => {
  const [t] = satTracks([storm({ motion: { kmh: 40, heading: 0 } })], [], 0, 30, never);
  assert.equal(t.path.length, 2);
  assert.ok(t.path[1][1] > -33);
});

test('donde llega el radar no se repite; sin movimiento medido o casi quieta no hay trayectoria', () => {
  assert.equal(satTracks([storm({})], [], 0, 60, () => true).length, 0);
  assert.equal(satTracks([storm({ motion: null })], [], 0, 60, never).length, 0);
  assert.equal(satTracks([storm({ motion: { kmh: 5, heading: 0 } })], [], 0, 60, never)[0].path.length, 0);
});

test('recorrido observado: solo si coincide con el movimiento medido', () => {
  const kmLon = 111.32 * Math.cos((33 * Math.PI) / 180);
  const ok = storm({ lon: -56 - 10 / kmLon });
  const jumped = storm({ lon: -56 + 80 / kmLon });
  assert.equal(satTracks([storm({})], [{ min: 10, storms: [ok] }], 0, 60, never)[0].past.length, 1);
  assert.equal(satTracks([storm({})], [{ min: 10, storms: [jumped] }], 0, 60, never)[0].past.length, 0);
});
