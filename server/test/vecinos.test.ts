import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VECINOS, VecinoFeed, alisar, nivelCl, nivelPy, zonaBr, zonaUy } from '../providers/vecinos/index.ts';
import type { WarningProps } from '../../shared/warnings.ts';

const fx = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures/vecinos', f), 'utf8');
const cfg = (p: string) => VECINOS.find((v) => v.pais === p)!;
const rss = (links: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${links.map((l) => `<item><title>a</title><link>${l}</link></item>`).join('')}</channel></rss>`;
const feed = (p: string, files: Record<string, string>) => {
  const c = cfg(p);
  const pedidos: string[] = [];
  const f = new VecinoFeed(c, async (u) => {
    pedidos.push(u);
    if (u === c.url) return rss(Object.keys(files));
    return files[u];
  });
  return { f, pedidos };
};

test('Uruguay: CAP real con país, organismo, nivel y zona legible; vencido no se muestra', async () => {
  const { f } = feed('UY', { 'https://www.inumet.gub.uy/a.xml': fx('uy.xml') });
  const en = Date.parse('2026-12-19T17:00:00-03:00');
  await f.refresh(en);
  assert.equal(f.status.ok, true);
  const [w] = f.features(en);
  assert.equal(w.properties.pais, 'UY');
  assert.equal(w.properties.organismo, 'INUMET');
  assert.equal(w.properties.level, 'amarillo');
  assert.match(w.properties.areaName!, /^Colonia, Durazno, Flores/);
  assert.equal(f.features(Date.parse('2026-12-19T19:00:00-03:00')).length, 0);
});

test('Chile y Brasil: nivel propio de cada organismo', async () => {
  const cl = feed('CL', { 'https://archivos.meteochile.gob.cl/a.xml': fx('cl.xml') });
  const en = Date.parse('2026-12-22T12:00:00-03:00');
  await cl.f.refresh(en);
  assert.deepEqual([cl.f.features(en)[0].properties.level, cl.f.features(en)[0].properties.nivelOficial], ['amarillo', 'Aviso']);
  const br = feed('BR', { 'https://apiprevmet3.inmet.gov.br/a': fx('br.xml') });
  const eb = Date.parse('2026-12-15T12:00:00-03:00');
  await br.f.refresh(eb);
  assert.deepEqual([br.f.features(eb)[0].properties.level, br.f.features(eb)[0].properties.nivelOficial], ['amarillo', 'Perigo Potencial']);
  const p = (severity: string, areaDesc = '') => ({ severity, areaDesc }) as WarningProps;
  assert.equal(nivelCl(p('Moderate')), 'naranja');
  assert.equal(nivelCl(p('Extreme')), 'rojo');
  assert.equal(nivelPy(p('Moderate', 'Mapa 1 - Rojo')), 'rojo');
});

test('Una cancelación saca el aviso y no se sigue un enlace a otro servidor', async () => {
  const uy = fx('uy.xml');
  const id = /<cap:identifier>([^<]+)/.exec(uy)![1];
  const cancel = uy
    .replace(id, `${id}.9`)
    .replace('<cap:msgType>Alert<', '<cap:msgType>Cancel<')
    .replace('<cap:scope>', `<cap:references>contacto@inumet.gub.uy,${id},2026-12-19T16:43:30-03:00</cap:references><cap:scope>`);
  const { f, pedidos } = feed('UY', { 'https://www.inumet.gub.uy/a.xml': uy, 'https://www.inumet.gub.uy/b.xml': cancel, 'https://otro.example/c.xml': uy });
  const en = Date.parse('2026-12-19T17:00:00-03:00');
  await f.refresh(en);
  assert.equal(f.features(en).length, 0);
  assert.ok(!pedidos.some((u) => u.includes('otro.example')));
});

test('Zonas y alisado de polígonos', () => {
  assert.equal(zonaUy('Rocha(Todo el departamento), Salto : Belén, Salto.').larga, 'Rocha (todo el departamento). Salto: Belén, Salto');
  assert.equal(zonaBr('Aviso para as Áreas: A, B, C, D, E').corta, 'A, B, C y 2 más');
  const ring = Array.from({ length: 101 }, (_, i) => [Math.cos((i / 50) * Math.PI), Math.sin((i / 50) * Math.PI)]);
  const a = alisar(ring, 0.02);
  assert.ok(a.length < 40 && a.length > 8);
  assert.deepEqual(a[0], ring[0]);
});
