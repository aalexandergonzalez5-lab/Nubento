import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCells, headingWord, matchShift, trackCells, type Grid, angleDiff, conePolygon, uncertainty, suspiciousCell, trendOf, frontBars, headingShort } from './nowcast.ts';

/** Grilla con "tormentas" gaussianas: [cx, cy, pico dBZ, radio]. */
function grid(w: number, h: number, storms: [number, number, number, number][]): Grid {
  const v = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let best = NaN;
      for (const [cx, cy, peak, r] of storms) {
        const d = peak - 40 * (((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
        if (d >= 10 && !(d <= best)) best = d;
      }
      v[y * w + x] = best;
    }
  return { v, w, h };
}

test('findCells: separa celdas y descarta las chicas', () => {
  const g = grid(80, 60, [[20, 20, 55, 6], [60, 40, 50, 5], [70, 10, 36, 1.2]]);
  const cells = findCells(g, 35, 4);
  assert.equal(cells.length, 2);
  assert.ok(Math.abs(cells[0].cx - 20) < 0.5 && Math.abs(cells[0].cy - 20) < 0.5);
  assert.ok(cells[0].max >= 54);
});

test('matchShift: encuentra el corrimiento, con afinado sub-píxel', () => {
  const prev = grid(80, 60, [[30, 30, 55, 7]]);
  const cur = grid(80, 60, [[34.5, 28, 55, 7]]);
  const c = findCells(cur, 35, 4)[0];
  const m = matchShift(prev, cur, c.box, 8);
  assert.ok(Math.abs(m.dx - 4.5) < 0.4, `dx ${m.dx}`);
  assert.ok(Math.abs(m.dy + 2) < 0.4, `dy ${m.dy}`);
  assert.ok(m.score > 0.9);
});

test('trackCells: velocidad medida y prestada de vecinas; sin vecinas no inventa', () => {
  // Dos celdas que se mueven 3 px a la derecha en 10 min, y una nueva (no estaba antes) cerca de ellas.
  const prev = grid(120, 80, [[20, 20, 55, 6], [40, 50, 52, 6]]);
  const cur = grid(120, 80, [[23, 20, 55, 6], [43, 50, 52, 6], [30, 35, 48, 5]]);
  const t = trackCells(prev, cur, { thr: 35, minPx: 4, dtAt: () => 10, r: 8, nearPx: 40 });
  assert.equal(t.length, 3);
  for (const k of t) assert.ok(Math.abs(k.vx - 0.3) < 0.05 && Math.abs(k.vy) < 0.05, JSON.stringify(k));
  assert.equal(t.find((k) => Math.abs(k.cx - 30) < 1)!.source, 'vecinas');
  // Una sola celda nueva, sin nada medido cerca: no se dibuja.
  const lone = trackCells(grid(60, 60, []), grid(60, 60, [[30, 30, 50, 5]]), { thr: 35, minPx: 4, dtAt: () => 10, r: 6, nearPx: 40 });
  assert.equal(lone.length, 0);
});

test('trackCells: control de calidad reemplaza la que no coincide con sus vecinas', () => {
  // Tres celdas van 3 px a la derecha; una cuarta, armada para que coincida con un corrimiento distinto.
  const prev = grid(160, 80, [[20, 20, 55, 6], [40, 50, 52, 6], [70, 20, 50, 6], [100, 52, 50, 6]]);
  const cur = grid(160, 80, [[23, 20, 55, 6], [43, 50, 52, 6], [73, 20, 50, 6], [100, 45, 50, 6]]);
  const base = { thr: 35, minPx: 4, dtAt: () => 10, r: 8, nearPx: 100 };
  const odd = (t: ReturnType<typeof trackCells>) => t.find((k) => Math.abs(k.cx - 100) < 1)!;
  assert.ok(Math.abs(odd(trackCells(prev, cur, base)).vy + 0.7) < 0.05);
  const fixed = odd(trackCells(prev, cur, { ...base, maxDev: 0.2 }));
  assert.equal(fixed.source, 'vecinas');
  assert.ok(Math.abs(fixed.vx - 0.3) < 0.05 && Math.abs(fixed.vy) < 0.05);
});

test('headingWord', () => {
  assert.equal(headingWord(0), 'el norte');
  assert.equal(headingWord(50), 'el noreste');
  assert.equal(headingWord(-90), 'el oeste');
  assert.equal(headingWord(350), 'el norte');
});

test('nearestCell y dropNear', async () => {
  const { nearestCell, dropNear } = await import('./nowcast.ts');
  const c = (cx: number, cy: number, max: number) => ({ cx, cy, max, area: 10, width: 3, box: [0, 0, 0, 0] as [number, number, number, number] });
  const cells = [c(10, 10, 60), c(14, 10, 50), c(40, 40, 55)];
  assert.equal(nearestCell(cells, 13, 11, 5)?.cx, 14);
  assert.equal(nearestCell(cells, 25, 25, 5), null);
  assert.deepEqual(dropNear(cells, 8).map((k) => k.cx), [10, 40]);
});

test('incertidumbre: crece si lo medido no coincide con lo observado', () => {
  const ok = uncertainty({ source: 'match', heading: 90, kmh: 40, pastHeading: 92, pastKmh: 41 });
  const mal = uncertainty({ source: 'match', heading: 90, kmh: 40, pastHeading: 150, pastKmh: 20 });
  assert.ok(ok.deg < 15 && ok.speed < 0.25);
  assert.ok(mal.deg > 35 && mal.speed > 0.4);
  assert.equal(uncertainty({ source: 'vecinas', heading: 0, kmh: 30 }).deg, 25);
  assert.equal(angleDiff(350, 10), 20);
});

test('cono: cerrado, hacia donde va y hasta la distancia con margen', () => {
  const p = conePolygon(0, 0, 1, 0, 60, { deg: 20, speed: 0.25 }, 3);
  assert.deepEqual(p[0], p.at(-1));
  const maxX = Math.max(...p.map((q) => q[0]));
  assert.ok(Math.abs(maxX - 78) < 0.01); // 60 px × 1,25 + 3
  assert.ok(Math.min(...p.map((q) => q[0])) >= -3.001); // atrás solo el radio de la tormenta
  const ys = p.filter((q) => q[0] > 70).map((q) => Math.abs(q[1]));
  assert.ok(Math.max(...ys) > 25); // se abre ±20°: a 78 px, ~26 px de ancho
});

test('suspiciousCell: una tormenta real pasa; una franja fina o un eco aislado no', () => {
  // Tormenta: núcleo de 55 dBZ con lluvia más débil alrededor (la gaussiana baja hasta 10 dBZ).
  const real = grid(80, 60, [[30, 30, 55, 10]]);
  const c = findCells(real, 45, 4)[0];
  assert.equal(suspiciousCell(real, c, 2), null);
  // Franja de 1 px de ancho y 30 de largo a 50 dBZ: interferencia.
  const ray = { v: new Float32Array(80 * 60).fill(NaN), w: 80, h: 60 };
  for (let x = 10; x < 40; x++) ray.v[30 * 80 + x] = 50;
  const r = findCells(ray, 45, 4)[0];
  assert.ok(r.width < 1.5, `ancho ${r.width}`);
  assert.match(suspiciousCell(ray, r, 2) ?? '', /^franja$/);
  // Mancha de 50 dBZ de 5×5 px sin nada alrededor: eco de terreno, no una tormenta.
  const blob = { v: new Float32Array(80 * 60).fill(NaN), w: 80, h: 60 };
  for (let y = 20; y < 25; y++) for (let x = 20; x < 25; x++) blob.v[y * 80 + x] = 50;
  const b = findCells(blob, 45, 4)[0];
  assert.ok(Math.abs(b.width - 5) < 0.6, `ancho ${b.width}`);
  assert.match(suspiciousCell(blob, b, 2) ?? '', /^aislado$/);
});

test('trendOf: crece, igual o se debilita', () => {
  assert.equal(trendOf({ max: 58, area: 20 }, { max: 52, area: 20 }), 'crece');
  assert.equal(trendOf({ max: 52, area: 30 }, { max: 52, area: 20 }), 'crece');
  assert.equal(trendOf({ max: 52, area: 20 }, { max: 53, area: 21 }), 'igual');
  assert.equal(trendOf({ max: 47, area: 20 }, { max: 52, area: 20 }), 'debilita');
});

test('marcas a lo ancho: perpendiculares al movimiento y más anchas lejos', () => {
  // Va hacia el este (x crece) a 1 px/min; ancho 4 px de cada lado; desvío posible 45°.
  const b = frontBars(10, 10, 1, 0, 4, 45, [15, 30]);
  assert.equal(b.length, 2);
  assert.deepEqual(b[0].a.map((v) => Math.round(v)), [25, 6 - 15]);
  assert.deepEqual(b[0].b.map((v) => Math.round(v)), [25, 14 + 15]);
  // A 30 min: medio ancho 4 + 30·tan 45° = 34.
  assert.equal(Math.round(b[1].b[1] - b[1].a[1]), 68);
  assert.deepEqual(frontBars(0, 0, 0, 0, 4, 10, [15]), []);
});

test('rumbo abreviado en 16 puntos', () => {
  assert.equal(headingShort(0), 'N');
  assert.equal(headingShort(67), 'ENE');
  assert.equal(headingShort(112), 'ESE');
  assert.equal(headingShort(250), 'OSO');
  assert.equal(headingShort(359), 'N');
});

test('trackCells: una supercelda fuerte que se desvía de sus vecinas se sigue con su propio movimiento', () => {
  // Tres celdas comunes van 3 px a la derecha; la fuerte (65 dBZ) va hacia arriba y a la izquierda, bien medida.
  const prev = grid(160, 80, [[20, 20, 50, 6], [40, 50, 50, 6], [70, 20, 50, 6], [110, 52, 65, 7]]);
  const cur = grid(160, 80, [[23, 20, 50, 6], [43, 50, 50, 6], [73, 20, 50, 6], [108, 46, 65, 7]]);
  const t = trackCells(prev, cur, { thr: 35, minPx: 4, dtAt: () => 10, r: 8, nearPx: 100, maxDev: 0.2 });
  const sup = t.find((k) => k.max >= 60)!;
  assert.equal(sup.source, 'match');
  assert.ok(Math.abs(sup.vx + 0.2) < 0.05 && Math.abs(sup.vy + 0.6) < 0.05, JSON.stringify(sup));
});

test('trackCells: si el mejor calce queda en el borde, busca más lejos', () => {
  // Se movió 9 px en 10 min con búsqueda de ±6: antes quedaba sin medir.
  const prev = grid(120, 60, [[30, 30, 60, 6]]);
  const cur = grid(120, 60, [[39, 30, 60, 6]]);
  const t = trackCells(prev, cur, { thr: 35, minPx: 4, dtAt: () => 10, r: 6, nearPx: 40 });
  assert.equal(t.length, 1);
  assert.ok(Math.abs(t[0].vx - 0.9) < 0.05, JSON.stringify(t[0]));
});
