import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import vecinas from '../data/vecinas.json' with { type: 'json' };
import { GRANDES, buscar, ciudadesGrandes, vecinaDe } from '../geo/buscar.ts';
import { lugarDe } from '../geo/lugar.ts';

const uno = (q: string) => { const l = buscar(q)[0]; return l && `${l.nombre}, ${l.provincia}`; };

test('buscar: también Chile, Uruguay, Paraguay y el sur de Brasil, con o sin acentos', () => {
  assert.deepEqual(['montevideo', 'santiago de chile', 'temuco', 'ASUNCIÓN', 'ciudad del este', 'porto alegre', 'florianopolis', 'curitiba', 'viña del mar', 'punta arenas'].map(uno), [
    'Montevideo, Uruguay', 'Santiago, Región Metropolitana, Chile', 'Temuco, La Araucanía, Chile', 'Asunción, Paraguay', 'Ciudad del Este, Alto Paraná, Paraguay',
    'Porto Alegre, Rio Grande do Sul, Brasil', 'Florianópolis, Santa Catarina, Brasil', 'Curitiba, Paraná, Brasil', 'Viña del Mar, Valparaíso, Chile', 'Punta Arenas, Magallanes, Chile',
  ]);
  assert.ok(buscar('rosario uruguay').every((l) => /Uruguay/.test(l.provincia)));
});

test('buscar: las ciudades argentinas siguen primero, y de Brasil solo el sur', () => {
  const g = ciudadesGrandes();
  assert.equal(g.length, GRANDES.length);
  assert.ok(g.every((l) => !/Chile|Uruguay|Paraguay$|Brasil/.test(l.provincia)), JSON.stringify(g.filter((l) => /Chile|Uruguay|Paraguay$|Brasil/.test(l.provincia))));
  assert.deepEqual([uno('rosario'), uno('santa fe'), uno('caba')], ['Rosario, Santa Fe', 'Santa Fe, Santa Fe', 'Ciudad Autónoma de Buenos Aires, Ciudad Autónoma de Buenos Aires']);
  const br = new Set((vecinas.grupos as unknown as string[][]).filter((x) => x[0] === 'BR').map((x) => x[1]));
  assert.deepEqual([...br].sort(), ['Paraná', 'Rio Grande do Sul', 'Santa Catarina']);
  assert.ok(!buscar('campinas').some((l) => /São Paulo/.test(l.provincia)));
});

test('vecinaDe: nombra el punto por la ciudad de al lado; en el mar, nada', () => {
  assert.equal(vecinaDe(-56.16, -34.9)?.nombre, 'Montevideo');
  assert.equal(vecinaDe(-70.67, -33.45)?.nombre, 'Santiago');
  assert.equal(vecinaDe(-50, -45), null);
  assert.equal(lugarDe('pelotas', true)?.nombre, 'Pelotas, Rio Grande do Sul, Brasil');
});
