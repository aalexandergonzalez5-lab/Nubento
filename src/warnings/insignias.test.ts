import test from 'node:test';
import assert from 'node:assert/strict';
import type { WarningFeature } from '../../shared/warnings.ts';
import { centro, insignias } from './insignias.ts';
import { trae } from './iconos.ts';

const caja = (x: number, y: number, l = 2) => ({ type: 'Polygon' as const, coordinates: [[[x, y], [x + l, y], [x + l, y + l], [x, y + l], [x, y]]] });
const f = (id: string, event: string, level: string, description = '', geometry: WarningFeature['geometry'] = caja(-60, -34), kind = 'alerta') =>
  ({ type: 'Feature', geometry, properties: { id, event, level, description, kind } }) as WarningFeature;

test('qué más puede traer sale del texto del aviso', () => {
  const smn = 'El área será afectada por tormentas de variada intensidad. Estas podrían estar acompañadas por abundantes precipitaciones, granizo, ráfagas intensas de hasta 90 km/h.';
  assert.deepEqual(trae('tormenta', 'Tormentas', smn), ['lluvia', 'granizo', 'viento']);
  assert.deepEqual(trae('tormenta', 'Tormentas', 'Tormentas aisladas.'), []);
  assert.deepEqual(trae('viento', 'Viento', 'Ráfagas de 90 km/h.'), []);
  assert.deepEqual(trae('viento', 'Viento Moderado', 'Probabilidad de tormentas de arena'), []);
  assert.deepEqual(trae('lluvia', 'Chuvas Intensas', 'Chuva entre 20 e 30 mm/h, ventos intensos (40-60 km/h).'), ['viento']);
  assert.deepEqual(trae('tormenta', 'TORMENTAS SEVERAS', 'TORMENTAS SEVERAS CON LLUVIAS INTENSAS, RAFAGAS Y CAIDA DE GRANIZO'), ['lluvia', 'granizo', 'viento']);
});

test('el ícono cae adentro aunque la zona sea curva', () => {
  const U = { type: 'Polygon' as const, coordinates: [[[0, 0], [6, 0], [6, 6], [4, 6], [4, 2], [2, 2], [2, 6], [0, 6], [0, 0]]] };
  const [x, y] = centro(U)!;
  assert.ok(y < 2 || x < 2 || x > 4, `${x},${y}`);
  assert.equal(centro(null), null);
});

test('una insignia por fenómeno y zona: nivel más alto, y las demás apiladas', () => {
  const xs = insignias([f('a', 'Tormentas', 'amarillo', 'granizo'), f('b', 'Tormentas', 'naranja'), f('c', 'Viento', 'amarillo'), f('d', 'Viento', 'amarillo', '', caja(-50, -20))]);
  assert.deepEqual(xs.map((x) => [x.icono, x.color, x.fila]), [['tormenta', 'naranja', 0], ['viento', 'amarillo', 1], ['viento', 'amarillo', 0]]);
  assert.deepEqual(xs[0].trae, ['granizo']);
});

test('los ACP llevan su color y los reemplazados no llevan ícono', () => {
  const xs = insignias([f('a', 'TORMENTAS SEVERAS', 'rojo', '', undefined, 'acp'), f('b', 'TORMENTAS FUERTES', 'rojo', '', undefined, 'acp')], new Set(['b']));
  assert.deepEqual(xs.map((x) => x.color), ['acp-severas']);
});
