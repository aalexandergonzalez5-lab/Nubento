import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelStore } from '../providers/modelos/index.ts';
import { cellOf, N } from '../providers/modelos/region.ts';
import { perfilSur, ship, superceldaSur } from '../providers/modelos/calc.ts';
import type { ModelSource, StepFields } from '../providers/modelos/fuentes.ts';

test('SHIP: fórmula y ajustes del SPC', () => {
  // 3000 J/kg, 13 g/kg, 7 °C/km, −12 °C, 25 m/s → 3000·13·7·12·25/42e6 = 1,95
  assert.ok(Math.abs(ship(3000, 13, 7, -12, 25, 3500)! - 1.95) < 0.01);
  // Topes: cortante 40 → 27, razón de mezcla 15 → 13,6, T500 −3 → −5,5.
  assert.ok(Math.abs(ship(3000, 15, 7, -3, 40, 3500)! - (3000 * 13.6 * 7 * 5.5 * 27) / 42e6) < 1e-9);
  // Ajustes por MUCAPE < 1300, gradiente < 5,8 y 0 °C < 2400 m.
  const base = (1000 * 12 * 5 * 10 * 20) / 42e6;
  assert.ok(Math.abs(ship(1000, 12, 5, -10, 20, 1200)! - base * (1000 / 1300) * (5 / 5.8) * 0.5) < 1e-9);
  assert.equal(ship(0, 12, 7, -10, 20, 3000), 0);
});

test('índice de supercelda: energía × giro × viento en altura, con sus topes', () => {
  const da = (x: number | null, y: number) => assert.ok(Math.abs(x! - y) < 1e-6, `${x} ≠ ${y}`);
  da(superceldaSur(1000, 100, 20), 1);
  da(superceldaSur(2000, 150, 25), 3.75);
  // Sin giro para este hemisferio, sin energía o sin viento en altura no hay supercelda.
  da(superceldaSur(3000, -50, 25), 0);
  da(superceldaSur(0, 300, 30), 0);
  da(superceldaSur(3000, 300, 9), 0);
  da(superceldaSur(6000, 100, 60), 4 * 1.5);
  assert.equal(superceldaSur(NaN, 100, 20), null);
});

test('giro cerca del suelo en el hemisferio sur: norte abajo y oeste arriba favorece; al revés, no', () => {
  const z = [500, 1000, 2000, 4000, 6000, 7000];
  const giro = (s: number) => perfilSur(0, -8 * s, 0, z, [4, 9, 14, 20, 26, 28], [-10 * s, -8 * s, -4 * s, 0, 0, 0], 1000)!.srh;
  assert.ok(giro(1) > 50, String(giro(1)));
  assert.ok(giro(-1) < giro(1) - 50, String(giro(-1)));
});

test('resumen por día en hora argentina, lluvia del día y máximos de la zona', async () => {
  const c = cellOf(-60.6, -32.9);
  const fill = (v: number) => new Float32Array(N).fill(v);
  // Corrida 18/12 12 UTC (09 h en Argentina); pasos cada 6 h hasta 48 h.
  const src: ModelSource = {
    id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [0, 6, 12, 18, 24, 30, 36, 42, 48], everyH: 6,
    latestRun: async () => new Date('2026-12-18T12:00:00Z'),
    step: async (_run, h): Promise<StepFields> => {
      const cape = fill(100 * h);
      cape[c + 1] = 5000; // un vecino con mucho CAPE: NO cuenta (se usa el valor del punto)
      cape[c] = h === 6 ? 900 : cape[c];
      return { cape, ship: fill(h / 10), shear: fill(10), gust: fill(h), precip: fill(h), fzl: fill(4000 - h), lr75: fill(7), shear01: fill(h / 4), pwat: fill(30), t2: fill(20 + h / 6), windex: fill(40 + h) };
    },
  };
  const store = new ModelStore([src]);
  await store.refresh(src, Date.parse('2026-12-18T13:00:00Z'));
  const r = store.point(-60.6, -32.9, Date.parse('2026-12-18T13:00:00Z'));
  const days = r.models[0].days;
  assert.deepEqual(days.map((d) => d.date), ['2026-12-18', '2026-12-19', '2026-12-20']);
  // 18/12: pasos de 12, 18 y 00 UTC (09, 15 y 21 h); el de 06 UTC ya es 03 h del 19.
  assert.equal(days[0].steps, 3);
  assert.equal(days[0].cape, 1200);
  assert.equal(days[0].peakHour, 21);
  // Temperatura: la más alta y la más baja de los pasos del día (09, 15 y 21 h: pasos 0, 6 y 12 h).
  assert.equal(days[0].tmax, 22);
  assert.equal(days[0].tmin, 20);
  // Cortante «con tormenta» y WINDEX: solo los pasos con CAPE de 100 o más (el de 0 h tiene CAPE 0 y no cuenta).
  assert.equal(days[0].shearStorm, 10);
  assert.equal(days[0].windex, 52);
  assert.equal(days[1].shear01, 9);
  assert.equal(days[0].precip, 12);
  assert.equal(days[0].fzl, 3990);
  // 19/12: pasos de 18 a 36 h → lluvia 36 − 12 = 24 mm.
  assert.equal(days[1].precip, 24);
  assert.equal(days[1].ship, 3.6);
});

test('acuerdo entre modelos: mediana (o promedio de dos) y nivel del día', async () => {
  const { consensus, dayLevel, chanceOf, nivelTexto } = await import('../../shared/modelos.ts');
  assert.equal(consensus([1.5, 0.8, null]), 1.15);
  assert.equal(consensus([0.2, 3, 0.6]), 0.6);
  assert.equal(consensus([null, null]), null);
  const day = (o: Partial<import('../../shared/modelos.ts').ModelDay>) => ({ date: 'x', steps: 5, cape: 1500, ship: 0.5, shear: 10, shear01: 3, lr75: 7, pwat: 30, shearStorm: 10, windex: 30, tmax: 30, tmin: 20, peakHour: 18, gust: 10, precip: 2, fzl: 4000, ...o });
  // Un solo modelo con SHIP 3 y los otros dos bajos: no sube a «fuertes».
  assert.equal(dayLevel([day({ ship: 3 }), day({ ship: 0.4 }), day({ ship: 0.6 })]).level, 1);
  // Dos de tres con SHIP > 1: sí.
  assert.equal(dayLevel([day({ ship: 3 }), day({ ship: 1.3 }), day({ ship: 0.6 })]).level, 2);
  // Severo pide las dos cosas a la vez: ambiente de supercelda y granizo o ráfagas fuertes. Una sola, «fuertes».
  assert.equal(dayLevel([day({ ship: 1.4, shearStorm: 25 }), day({ ship: 1.4, shearStorm: 25 })]).level, 3);
  // Mucho viento en altura sin señal de granizo ni ráfagas: pasa casi todos los días de verano y no es «fuertes».
  assert.equal(dayLevel([day({ ship: 0.3, shearStorm: 25 }), day({ ship: 0.3, shearStorm: 25 })]).level, 1);
  assert.equal(dayLevel([day({ ship: 0.7, shearStorm: 25 }), day({ ship: 0.6, shearStorm: 25 })]).level, 2);
  // Un modelo solo de tres con tormenta, por fuerte que la dé: pocas chances.
  const seco = day({ precip: 0, ship: 0, shearStorm: null, windex: null });
  const uno = dayLevel([day({ ship: 5, shearStorm: 30, windex: 80 }), seco, seco]);
  assert.equal(uno.level, 1);
  assert.equal(nivelTexto(uno), 'Pocas chances de tormentas');
  assert.equal(nivelTexto(dayLevel([day({}), day({}), seco])), 'Tormentas posibles');
  assert.equal(dayLevel([day({ windex: 70 }), day({ windex: 70 })]).level, 2);
  assert.deepEqual([chanceOf(0, 3), chanceOf(1, 3), chanceOf(2, 3), chanceOf(3, 3), chanceOf(1, 2)], [0, 1, 2, 3, 1]);
});

test('modelos: lo guardado vuelve igual (redondeado) y se usa al arrancar sin recalcular', async () => {
  const { encodeRun, decodeRun } = await import('../providers/modelos/guardado.ts');
  const { ModelStore, addStep } = await import('../providers/modelos/index.ts');
  const { N, cellOf } = await import('../providers/modelos/region.ts');
  const fill = (v: number) => new Float32Array(N).fill(v);
  const days: import('../providers/modelos/index.ts').DayGrid[] = [];
  addStep(days, Date.parse('2026-12-18T18:00:00Z'), { cape: fill(1234.4), ship: fill(1.234), shear: fill(21.26), gust: fill(9.94), precip: fill(3), fzl: fill(4012), lr75: fill(7.1), shear01: null, pwat: fill(33.3), t2: fill(28.27), windex: null }, fill(0), null);
  const run = new Date('2026-12-18T12:00:00Z');
  const back = decodeRun(encodeRun({ run, days }))!;
  assert.equal(back.run.toISOString(), run.toISOString());
  const c = cellOf(-60.6, -32.9);
  assert.equal(back.days[0].cape[c], 1234);
  assert.ok(Math.abs(back.days[0].ship![c] - 1.23) < 1e-6);
  assert.equal(back.days[0].shear01, null);
  assert.ok(Math.abs(back.days[0].tmax[c] - 28.3) < 1e-4);
  // Al arrancar se lee lo guardado: el punto tiene datos sin haber calculado nada.
  let computed = 0;
  const src = { id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [], everyH: 12, latestRun: async () => run, step: async () => { throw new Error('no'); } } as unknown as import('../providers/modelos/fuentes.ts').ModelSource;
  const store = new ModelStore([src], () => {}, async () => { computed++; return []; }, () => ({ load: async () => back, save: async () => {} }));
  await store.loadSaved();
  const p = store.point(-60.6, -32.9, Date.parse('2026-12-18T19:00:00Z'));
  assert.equal(p.models[0].days[0].cape, 1234);
  assert.equal(computed, 0);
});

test('granizo grande cuenta el ambiente de supercelda (no puede salir superceldas alta con granizo muy baja)', async () => {
  const { dayProbs } = await import('../../shared/modelos.ts');
  const d = (o: object) => ({ date: 'x', steps: 5, cape: 2500, ship: 0.5, shear: 25, shear01: 5, lr75: 6.5, pwat: 30, peakHour: 18, shearStorm: 25, windex: 30, tmax: 30, tmin: 20, gust: 10, precip: 5, fzl: 4000, ...o });
  const k = dayProbs([d({}), d({}), d({ ship: null, lr75: null, windex: null })]);
  assert.equal(k.sup.c, 3);
  assert.equal(k.hail.c, 3);
});

test('pasos lejanos: sin índices de tormenta (no los de la mañana) y sin un último día cortado', async () => {
  const { computeRun } = await import('../providers/modelos/index.ts');
  const f = (v: number) => new Float32Array(N).fill(v);
  const paso = (_: Date, h: number, no = false): StepFields => ({ cape: f(1500), gust: f(9), precip: f(h), t2: f(20), shear: f(no ? NaN : 25), fzl: f(no ? NaN : 4000), ship: no ? null : f(2), lr75: null, shear01: null, pwat: null, windex: null });
  const src = { id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [0, 6, 12], everyH: 12, latestRun: async () => null, step: async (r: Date, h: number) => paso(r, h), lejos: { steps: [18, 24, 30, 36, 42, 48], step: async (r: Date, h: number) => paso(r, h, true) } } as ModelSource;
  // 12 UTC: 9 h del 18; el paso de 48 h es a las 9 h del 20.
  const ds = await computeRun(src, new Date('2026-12-18T12:00:00Z'), 0);
  assert.deepEqual(ds.map((d) => d.date), ['2026-12-18', '2026-12-19']);
  assert.equal(ds[0].ship![0], 2);
  assert.ok(Number.isNaN(ds[1].shear[0]) && Number.isNaN(ds[1].shearStorm[0]));
  assert.equal(ds[1].accEnd[0] - ds[1].accStart[0], 24);
});

test('por parte del día: solo las que los pasos cubren enteras, y se guardan', async () => {
  const { computeRun } = await import('../providers/modelos/index.ts');
  const { encodeRun, decodeRun } = await import('../providers/modelos/guardado.ts');
  const f = (v: number) => new Float32Array(N).fill(v);
  const src = { id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [0, 3, 6, 9, 12, 15, 18, 21, 24, 30, 36], everyH: 12, latestRun: async () => null,
    step: async (_: Date, h: number): Promise<StepFields> => ({ cape: f(h * 100), gust: f(9), precip: f(h), t2: f(h), shear: f(5), fzl: f(4000), ship: null, lr75: null, shear01: null, pwat: null, windex: null }) } as ModelSource;
  // 12 UTC son las 9: la mañana del 18 queda a medias; tarde y noche, enteras.
  const run = new Date('2026-12-18T12:00:00Z');
  const [a, b] = decodeRun(encodeRun({ run, days: await computeRun(src, run, 0) }))!.days;
  assert.equal(a.mm1, null);
  assert.deepEqual([a.mm2![0], a.mm3![0], a.te2![0]], [6, 6, 7.5]);
  assert.deepEqual([b.mm0![0], b.mm1, b.mm2], [6, null, null]);
  // El CAPE de cada parte es el más alto, contando el de cuando empieza.
  assert.deepEqual([a.ca1, a.ca2![0], a.ca3![0]], [null, 900, 1500]);
});

test('superficie del modelo: entre los dos pasos que rodean la hora, y sobrevive al guardado', async () => {
  const { computeRun } = await import('../providers/modelos/index.ts');
  const { encodeRun, decodeRun } = await import('../providers/modelos/guardado.ts');
  const f = (v: number) => new Float32Array(N).fill(v);
  const run = new Date('2026-12-18T12:00:00Z');
  const src = { id: 'ecmwf', name: 'ECMWF', capeKind: 'MU', steps: [3, 6, 9, 12, 39], sup: true, everyH: 12, latestRun: async () => run,
    step: async (_: Date, h: number): Promise<StepFields> => ({ cape: f(0), gust: f(10), precip: f(h * 2), t2: f(h), shear: f(5), fzl: f(4000), ship: null, lr75: null, shear01: null, pwat: null, windex: null, sup: { hu: f(50 + h), pr: f(1010 + h), u: f(0), v: f(-5), nu: f(80) } }) } as ModelSource;
  const g = decodeRun(encodeRun({ run, days: await computeRun(src, run, 0) }))!;
  assert.deepEqual(g.days.flatMap((d) => d.horas ?? []).map((h) => h.dt), [3, 3, 3, 3]);
  const store = new ModelStore([src], () => {}, undefined, () => ({ load: async () => g, save: async () => {} }));
  await store.loadSaved();
  const a = Date.parse('2026-12-18T16:30:00Z');
  const { run: _r, ...m } = store.superficie(-60.6, -32.9, a)!;
  // Viento del norte de 5 m/s: 18 km/h y dirección 0.
  assert.deepEqual(m, { nombre: 'ECMWF', temp: 4.5, hum: 55, presion: 1014.5, viento: 18, dir: 0, rafaga: 36, nubes: 80, mm: 6, horas: 3 });
  assert.equal(store.superficie(-60.6, -32.9, run.getTime() + 13 * 3600_000), null);
  assert.equal(store.superficie(10, -32.9, a), null);
});

test('viento de cada hora: se guarda, se interpola y falta sin romper', async () => {
  const { computeRun } = await import('../providers/modelos/index.ts');
  const { encodeRun, decodeRun } = await import('../providers/modelos/guardado.ts');
  const f = (v: number) => new Float32Array(N).fill(v), run = new Date('2026-12-18T12:00:00Z');
  const src = { id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [3, 6], everyH: 12, latestRun: async () => run,
    step: async (_: Date, h: number): Promise<StepFields> => ({ cape: f(0), gust: f(10), precip: f(0), t2: f(20), shear: f(5), fzl: f(4000), ship: null, lr75: null, shear01: null, pwat: null, windex: null, viento: { mu: f(h), mv: f(-h), cu: f(20), cv: f(0), v5: f(25), h3: f(120), wi: f(40), sh: f(h / 6), ro: f(1), lr: f(7), fz: f(4000 - 100 * h) } }) } as ModelSource;
  const g = decodeRun(encodeRun({ run, days: await computeRun(src, run, 0) }))!;
  const store = new ModelStore([src], () => {}, undefined, () => ({ load: async () => g, save: async () => {} }));
  await store.loadSaved();
  assert.deepEqual(store.viento(-60.6, -32.9, Date.parse('2026-12-18T16:30:00Z')), { mu: 4.5, mv: -4.5, cu: 20, cv: 0, v5: 25, h3: 120, wi: 40, sh: 0.75, ro: 1, lr: 7, fz: 3550, shMin: 0.75, roMin: 1 });
  // Lo guardado por una versión anterior no trae el ambiente de cada hora: el viento sirve igual.
  for (const d of g.days) for (const h of d.vientos ?? []) for (const k of ['sh', 'ro', 'lr', 'fz'] as const) delete (h.c as Partial<typeof h.c>)[k];
  const viejo = decodeRun(encodeRun(g))!;
  assert.equal(viejo.days[0].vientos![0].c.mu[0], 3);
  assert.equal(viejo.days[0].vientos![0].c.sh, undefined);
  assert.equal(viejo.days[0].vientos![0].c.fz, undefined);
  assert.equal(store.viento(-60.6, -32.9, Date.parse('2026-12-19T16:30:00Z')), null);
});

test('modelos: un pedido que falla se repite solo; un «no existe» no', async () => {
  const { insistir } = await import('../providers/modelos/fuentes.ts');
  let n = 0;
  assert.equal(await insistir(async () => { if (++n < 3) throw new Error('corte'); return 'ok'; }, [1, 1, 1]), 'ok');
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(insistir(async () => { n++; throw Object.assign(new Error('404'), { fijo: true }); }, [1, 1, 1]), /404/);
  assert.equal(n, 1);
  n = 0;
  await assert.rejects(insistir(async () => { n++; throw new Error('corte'); }, [1, 1]), /corte/);
  assert.equal(n, 3);
});

test('modelos: los pasos que se bajan a la vez se suman en orden y un error corta la corrida', async () => {
  const { computeRun } = await import('../providers/modelos/index.ts');
  const { N } = await import('../providers/modelos/region.ts');
  const fill = (v: number) => new Float32Array(N).fill(v);
  let vivos = 0, max = 0;
  const src = (falla: number) => ({ id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [6, 12, 18, 24], everyH: 12, latestRun: async () => null,
    step: async (_: Date, h: number) => {
      max = Math.max(max, ++vivos);
      // Los primeros tardan más: llegan al revés.
      await new Promise((r) => setTimeout(r, 40 - h));
      vivos--;
      if (h === falla) throw new Error('sin paso');
      return { cape: fill(100), ship: null, shear: fill(1), gust: fill(5), precip: fill(h), fzl: fill(4000), lr75: null, shear01: null, pwat: null, t2: fill(20), windex: null };
    } }) as unknown as import('../providers/modelos/fuentes.ts').ModelSource;
  const run = new Date('2026-12-18T00:00:00Z');
  const ds = await computeRun(src(0), run, 0);
  assert.equal(max, 3);
  // Si se sumaran desordenados, la lluvia acumulada no cerraría.
  assert.equal(ds.reduce((a, d) => a + d.accEnd[0] - d.accStart[0], 0), 24);
  await assert.rejects(computeRun(src(18), run, 0), /sin paso/);
});

test('modelos: el disco guarda la corrida y, mientras no haya nada, lee la copia vieja', async () => {
  const { discoFile, localFile } = await import('../github-file.ts');
  const { mkdtemp, readdir, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'nb-'));
  try {
    const vieja = localFile(join(dir, 'vieja'));
    await vieja.writeBytes(Buffer.from('github'), '');
    const f = discoFile(join(dir, 'modelos', 'gfs.bin'), vieja);
    assert.equal(String(await f.readBytes()), 'github');
    await f.writeBytes(Buffer.from('disco'), '');
    assert.equal(String(await f.readBytes()), 'disco');
    assert.deepEqual(await readdir(join(dir, 'modelos')), ['gfs.bin']);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('modelos: lo guardado en el celu se muestra sin los días que ya pasaron', async () => {
  const { vigente } = await import('../../src/ui/modelos.ts');
  const d = { models: [{ id: 'gfs', days: [{ date: '2026-12-21' }, { date: '2026-12-22' }] }] } as unknown as import('../../shared/modelos.ts').ModelsPointResponse;
  // 01 UTC del 22 todavía es 21 en Argentina.
  assert.equal(vigente(d, Date.parse('2026-12-22T01:00:00Z'))!.models[0].days.length, 2);
  assert.equal(vigente(d, Date.parse('2026-12-22T12:00:00Z'))!.models[0].days.length, 1);
  assert.equal(vigente(d, Date.parse('2026-12-24T12:00:00Z')), null);
});

test('una corrida guardada con campos que ya no existen se lee igual, sin correr los demás', async () => {
  const { encodeRun, decodeRun } = await import('../providers/modelos/guardado.ts');
  const { brotliCompressSync, brotliDecompressSync } = await import('node:zlib');
  const f = (v: number) => new Float32Array(N).fill(v);
  const d = { date: '2026-12-23', steps: 8, cape: f(1500), ship: f(1), capeStorm: f(900), rota: f(2), shipDia: f(1.5), ca2: f(700) } as never;
  const raw = brotliDecompressSync(encodeRun({ run: new Date('2026-12-23T00:00:00Z'), days: [d] }));
  // Como la guardaba la versión anterior: el índice se llamaba de otra manera.
  const viejo = Buffer.from(raw);
  viejo.write('"torn"', viejo.indexOf('"rota"'));
  const back = decodeRun(brotliCompressSync(viejo))!.days[0];
  assert.deepEqual([back.cape[5], back.capeStorm![5], back.rota, back.shipDia![5], back.ca2![5]], [1500, 900, null, 1.5, 700]);
});

test('índice de supercelda por tramo: promedio entre que empieza y termina, solo con tormenta, y el de cada parte', async () => {
  const { computeRun } = await import('../providers/modelos/index.ts');
  const f = (v: number) => new Float32Array(N).fill(v);
  const rota: Record<number, number> = { 3: 2, 6: 4, 9: 1, 12: 8, 15: 6 }, mm: Record<number, number> = { 3: 0, 6: 5, 9: 10, 12: 10, 15: 10 };
  const src = { id: 'gfs', name: 'GFS', capeKind: 'MU', steps: [3, 6, 9, 12, 15], everyH: 12, latestRun: async () => null,
    step: async (_: Date, h: number): Promise<StepFields> => ({ cape: f(1500), gust: f(9), precip: f(mm[h]), t2: f(20), shear: f(25), fzl: f(4000), ship: null, rota: f(rota[h]), lr75: null, shear01: null, pwat: null, windex: null }) } as ModelSource;
  // Corrida de las 6 de la mañana: llueve de 9 a 12 (mañana) y de 12 a 15 (tarde); de 15 en adelante, no.
  const [a] = await computeRun(src, new Date('2026-12-18T09:00:00Z'), 0);
  assert.deepEqual([a.rota![0], a.rotaDia![0], a.ro2![0]], [3, 8, 2.5]);
});

test('supercelda: manda el giro del viento; el modelo que no lo da sigue con energía y viento', async () => {
  const { dayLevel, dayProbs } = await import('../../shared/modelos.ts');
  const { peligrosDia, peligrosEn, supPartes } = await import('../../shared/riesgo.ts');
  const d = (o: object) => ({ date: 'x', steps: 5, cape: 2500, ship: 0.2, shear: 25, shear01: 5, lr75: 6.5, pwat: 30, peakHour: 18, shearStorm: 25, windex: 30, tmax: 30, tmin: 20, gust: 10, precip: 5, fzl: 4000, capeStorm: 2500, ...o });
  const c = (...os: object[]) => dayProbs(os.map(d)).sup.c;
  // Energía y viento sin giro: no. Con giro y algo menos de energía: sí. Sin tormenta: nunca.
  assert.deepEqual([c({ rota: 0.8 }, { rota: 0.8 }), c({ rota: 3, capeStorm: 700, shearStorm: null }, { rota: 3 }), c({ rota: 9, precip: 0, capeStorm: 0 })], [0, 3, 0]);
  // El ICON y lo guardado antes no traen el giro: no restan.
  assert.deepEqual([c({ rota: 3 }, { rota: 3 }, {}), c({}, {})], [3, 3]);
  assert.deepEqual([3, 6, 12, 20].map((rota) => peligrosDia([d({ rota }), d({ rota })]).supercelda.f), [0, 1, 2, 3]);
  // No mueve el nivel del día, del que salen los avisos.
  assert.equal(dayLevel([d({ rota: 9 }), d({ rota: 9 })]).level, dayLevel([d({ rota: 0 }), d({ rota: 0 })]).level);
  // Cada parte del día con su índice, y nunca más que el día.
  const q = (mm: number, rota: number) => ({ mm, t: 25, cape: 1500, rota }), ds = [1, 2].map(() => d({ rota: 5, partes: [q(0, 0), q(5, 1), q(8, 5), q(3, 1)] }));
  assert.deepEqual([supPartes(ds, 3), supPartes(ds, 1)], [[0, 0, 3, 0], [0, 0, 1, 0]]);
  assert.deepEqual([1, 2].map((k) => peligrosEn(ds, undefined, [k])!.supercelda), [0, 3]);
});
