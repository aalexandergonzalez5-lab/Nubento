import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseNube, medir, tipoDe, type AmbienteTipo, type Forma } from '../../shared/tipo-tormenta.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import { limpiar } from '../limpieza.ts';

const t = (s: Partial<SatStorm>, f: Partial<Forma> = {}, a: Partial<AmbienteTipo> = {}) =>
  tipoDe({ areaKm2: 900, big: false, ageMin: 30, ot: null, signals: [], ...s } as SatStorm, { zona: null, celdas: 1, sup: 0, ...f }, { shear: 8, arriba: null, ...a });
const ot = (n: number) => ({ n, minC: -75, maxDiffK: 9 });

test('tipo: cada forma con su nombre', () => {
  assert.equal(t({}).id, 'simple');
  assert.equal(t({ areaKm2: 4000, ageMin: 90, ot: ot(3), signals: ['ot'] }, { celdas: 2, zona: { largo: 60, ancho: 35 } }, { shear: 14 }).id, 'multicelda');
  assert.equal(t({ areaKm2: 60_000 }, { celdas: 6, zona: { largo: 220, ancho: 150 } }).id, 'scm');
  assert.equal(t({ areaKm2: 40_000 }, { celdas: 6, zona: { largo: 300, ancho: 40 } }).id, 'linea');
  assert.equal(t({ areaKm2: 200_000, big: true }, { celdas: 8, zona: { largo: 300, ancho: 220 } }).ccm, true);
});

test('tipo: supercelda, sola o adentro de un sistema, y nunca «muy probable»', () => {
  const s = t({ areaKm2: 5000, ageMin: 100, ot: ot(1), signals: ['ot', 'uv'] }, { sup: 3 }, { shear: 27, arriba: 34 });
  assert.deepEqual([s.id, s.c, s.variante], ['supercelda', 2, undefined]);
  const m = t({ areaKm2: 90_000 }, { celdas: 7, zona: { largo: 250, ancho: 160 }, sup: 3 }, { shear: 27 });
  assert.deepEqual([m.id, m.adentro, m.otra], ['scm', 2, undefined]);
});

test('tipo: varias zonas de rayos no tapan a una supercelda (La Rioja, 23/12/2026)', () => {
  const s = { areaKm2: 18_646, ageMin: 60, ot: ot(1), signals: ['ot', 'uv', 'salto'] } as Partial<SatStorm>, f = { celdas: 4, zona: { largo: 37, ancho: 25 } };
  const x = t(s, { ...f, sup: 3 }, { shear: 35 });
  assert.deepEqual([x.id, x.c], ['supercelda', 2]);
  const y = t(s, { ...f, sup: 2 }, { shear: 35 });
  assert.deepEqual([y.id, y.c, y.otra], ['supercelda', 1, 'multicelda']);
  assert.equal(t({ ...s, areaKm2: 45_000 }, { ...f, sup: 3 }, { shear: 35 }).id, 'supercelda', 'el yunque grande no la hace un SCM');
  // Una multicelda común sigue siendo eso, aunque tenga muchos topes.
  assert.equal(t({ ...s, ot: ot(4) }, { ...f, sup: 1 }, { shear: 12 }).id, 'multicelda');
});

test('tipo: LP, clásica o HP piden varias señales', () => {
  const v = (a: Partial<AmbienteTipo>, sup: 1 | 2 | 3 = 2) => t({ areaKm2: 5000, ageMin: 100, signals: ['salto'] }, { sup }, { shear: 35, ...a }).variante;
  assert.equal(v({ arriba: 32, base: 1700, kmh: 75, ancho: 30 }), 'lp');
  assert.equal(v({ arriba: 32, base: 1700, kmh: 75, ancho: 30, mucha: true }), 'clasica', 'con lluvia intensa muy probable no es de poca lluvia');
  assert.equal(v({ arriba: 32 }), undefined, 'el viento de arriba solo no alcanza');
  assert.equal(v({ arriba: 12, base: 700, kmh: 20, ancho: 35 }), 'hp');
  assert.equal(v({ arriba: 22, base: 1000, kmh: 40, ancho: 25 }), 'clasica');
  // Zona norte del GBA, 23/12/2026: chance baja, pero con todas las señales de LP se nombra como posibilidad; una clásica no.
  const zn = (a: Partial<AmbienteTipo>, sup: 0 | 1) => t({ areaKm2: 6635, ageMin: 90, signals: ['salto'] }, { sup }, { shear: 38, ...a });
  assert.deepEqual([zn({ arriba: 32, base: 1850, kmh: 75 }, 1).otra, zn({ arriba: 32, base: 1850, kmh: 75 }, 1).variante], ['supercelda', 'lp']);
  assert.equal(zn({ arriba: 20, base: 900, kmh: 35 }, 1).variante, undefined);
  assert.equal(zn({ arriba: 32, base: 1850, kmh: 75 }, 0).variante, undefined, 'sin chance de supercelda no se nombra');
  assert.ok(Math.abs(baseNube(31, 40) - 1900) < 150 && baseNube(20, 100) < 5);
});

test('tipo: sin modelos se avisa y no se asegura', () => {
  const x = t({ signals: ['ot', 'uv'], ot: ot(1) }, {}, { shear: null });
  assert.ok(x.falta && x.c <= 2);
  assert.ok(!t({}).falta);
});

test('medir: largo y ancho de la zona de rayos, en cualquier dirección', () => {
  const ps = Array.from({ length: 400 }, (_, i) => { const a = (i / 399 - 0.5) * 200, b = ((i * 7) % 20) - 10; return { lon: -60 + (a * 0.707 - b * 0.707) / (111.32 * Math.cos((34 * Math.PI) / 180)), lat: -34 + (a * 0.707 + b * 0.707) / 111.32 }; });
  const z = medir(ps)!;
  assert.ok(Math.abs(z.largo - 180) < 12 && Math.abs(z.ancho - 18) < 6, JSON.stringify(z));
  assert.equal(medir(ps.slice(0, 5)), null);
});

test('limpieza: saca lo de más de 24 h y lo cortado, y no toca lo ajeno', async () => {
  const d = await mkdtemp(join(tmpdir(), 'nb-limpieza-')), ahora = Date.now();
  const pon = async (f: string, h: number) => { await writeFile(join(d, f), 'x'); await utimes(join(d, f), new Date(ahora - h * 3_600_000), new Date(ahora - h * 3_600_000)); };
  await pon('20263561400-1797948020500.ir', 30);
  await pon('20263561400-1797948020500.calc.tmp', 2);
  await pon('202612220620.bin', 23);
  await pon('499400.ray', 27);
  await pon('lecturas-2026-01-01.jsonl', 5000);
  assert.equal(await limpiar([d, join(d, 'no-existe')], ahora), 3);
  assert.deepEqual((await readdir(d)).sort(), ['202612220620.bin', 'lecturas-2026-01-01.jsonl']);
});
