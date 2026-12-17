/**
 * Nowcasting por extrapolación: hacia dónde se mueven las tormentas si siguen igual.
 * Lógica pura (sin DOM ni mapa): testeable en Node.
 *
 * Cómo funciona (método tipo TREC, el clásico de los servicios meteorológicos):
 *  1. En el último mosaico de reflectividad se buscan las celdas: zonas conectadas por encima de un umbral (35 dBZ).
 *  2. Para cada celda se busca en el barrido anterior (~10 min antes) el desplazamiento que mejor hace coincidir
 *     la ventana de la celda (correlación cruzada normalizada). Ese desplazamiento dividido el tiempo es la velocidad.
 *  3. Si una celda no tiene buena coincidencia (recién formada, se deshizo), se usa la mediana de las celdas
 *     vecinas que sí la tienen. Si no hay ninguna, no se dibuja nada: mejor nada que inventar.
 *
 * Es una ESTIMACIÓN: supone que la tormenta mantiene velocidad y rumbo. No predice si se forma, crece o se disipa.
 */

/** Grilla de valores (dBZ). NaN = sin eco / sin dato. */
export interface Grid {
  v: Float32Array;
  w: number;
  h: number;
}

export interface Cell {
  /** Centroide ponderado (px de la grilla). */
  cx: number;
  cy: number;
  /** Máximo dBZ de la celda. */
  max: number;
  /** Píxeles por encima del umbral. */
  area: number;
  /** Caja [x0, y0, x1, y1] inclusiva. */
  box: [number, number, number, number];
  /** Ancho (px) en la dirección más angosta, por los momentos de segundo orden: una franja de ancho W da ≈ W. */
  width: number;
}

/** Celdas: componentes conectadas (8 vecinos) con dBZ ≥ thr y al menos minPx píxeles. Ordenadas por máximo. */
export function findCells(g: Grid, thr: number, minPx: number): Cell[] {
  const { v, w, h } = g;
  const seen = new Uint8Array(w * h);
  const cells: Cell[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !(v[i] >= thr)) continue;
    seen[i] = 1;
    stack.push(i);
    let sw = 0, sx = 0, sy = 0, max = -Infinity, area = 0;
    let mx = 0, my = 0, mxx = 0, myy = 0, mxy = 0;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % w, y = (j - x) / w;
      const wt = v[j] - thr + 1;
      sw += wt; sx += wt * x; sy += wt * y; area++;
      mx += x; my += y; mxx += x * x; myy += y * y; mxy += x * y;
      if (v[j] > max) max = v[j];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const k = ny * w + nx;
          if (!seen[k] && v[k] >= thr) { seen[k] = 1; stack.push(k); }
        }
    }
    if (area >= minPx) {
      // Varianzas (+1/12: cada píxel es un cuadradito, no un punto) y el autovalor menor = dirección más angosta.
      const ax = mx / area, ay = my / area;
      const vxx = mxx / area - ax * ax + 1 / 12, vyy = myy / area - ay * ay + 1 / 12, vxy = mxy / area - ax * ay;
      const lmin = (vxx + vyy) / 2 - Math.sqrt(((vxx - vyy) / 2) ** 2 + vxy * vxy);
      cells.push({ cx: sx / sw, cy: sy / sw, max, area, box: [x0, y0, x1, y1], width: Math.sqrt(12 * Math.max(lmin, 1 / 12)) });
    }
  }
  return cells.sort((a, b) => b.max - a.max);
}

/** Valor para comparar: solo importa la precipitación (por encima de 15 dBZ); sin eco = 0. */
const val = (x: number) => (x > 15 ? x - 15 : 0);

/**
 * Desplazamiento (px) que lleva el barrido anterior al actual en la ventana `box` (ampliada `margin`):
 * cur(p) ≈ prev(p − d). Busca en ±r px y afina con una parábola. score: correlación normalizada (−1 a 1).
 */
export function matchShift(prev: Grid, cur: Grid, box: Cell['box'], r: number, margin = 4) {
  const { w, h } = cur;
  const x0 = Math.max(0, box[0] - margin), y0 = Math.max(0, box[1] - margin);
  const x1 = Math.min(w - 1, box[2] + margin), y1 = Math.min(h - 1, box[3] + margin);
  const ww = x1 - x0 + 1, wh = y1 - y0 + 1;
  const a = new Float32Array(ww * wh);
  let am = 0;
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) am += a[y * ww + x] = val(cur.v[(y0 + y) * w + x0 + x]);
  am /= a.length;
  let aa = 0;
  for (let i = 0; i < a.length; i++) aa += (a[i] - am) ** 2;
  const side = 2 * r + 1;
  const scores = new Float32Array(side * side).fill(-2);
  let best = -2, bdx = 0, bdy = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      // Ventana del anterior corrida −d; afuera de la grilla cuenta como sin eco.
      let bm = 0;
      const b = new Float32Array(a.length);
      for (let y = 0; y < wh; y++) {
        const py = y0 + y - dy;
        for (let x = 0; x < ww; x++) {
          const px = x0 + x - dx;
          const q = px < 0 || py < 0 || px >= w || py >= h ? 0 : val(prev.v[py * w + px]);
          b[y * ww + x] = q;
          bm += q;
        }
      }
      bm /= b.length;
      let ab = 0, bb = 0;
      for (let i = 0; i < a.length; i++) {
        const db = b[i] - bm;
        ab += (a[i] - am) * db;
        bb += db * db;
      }
      const s = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : -1;
      scores[(dy + r) * side + dx + r] = s;
      if (s > best || (s === best && dx * dx + dy * dy < bdx * bdx + bdy * bdy)) { best = s; bdx = dx; bdy = dy; }
    }
  // Afinado sub-píxel: vértice de la parábola por los tres puntos alrededor del mejor.
  const at = (dx: number, dy: number) => scores[(dy + r) * side + dx + r];
  const refine = (m: number, c: number, p: number) => {
    const den = m - 2 * c + p;
    return den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (m - p)) / den)) : 0;
  };
  const fx = Math.abs(bdx) < r ? refine(at(bdx - 1, bdy), best, at(bdx + 1, bdy)) : 0;
  const fy = Math.abs(bdy) < r ? refine(at(bdx, bdy - 1), best, at(bdx, bdy + 1)) : 0;
  return { dx: bdx + fx, dy: bdy + fy, score: best, edge: Math.abs(bdx) === r || Math.abs(bdy) === r };
}

/** Núcleo fuerte (dBZ): una tormenta así no es un eco falso suelto, aunque su movimiento sea difícil de medir. */
export const STRONG_DBZ = 55;

export interface Track extends Cell {
  /** Velocidad en px de la grilla por minuto. */
  vx: number;
  vy: number;
  /** 'match': medida en esta celda; 'vecinas': mediana de celdas cercanas (no tenía buena coincidencia). */
  source: 'match' | 'vecinas';
  /** Por qué no sirvió su propia medida (si source es 'vecinas'): para revisar. */
  why?: string;
}

export interface TrackOptions {
  /** Umbral de celda (dBZ). */
  thr: number;
  /** Área mínima de una celda (px). */
  minPx: number;
  /** Minutos entre el barrido anterior y el actual, según dónde esté la celda (cada radar escanea a su hora). */
  dtAt: (x: number, y: number) => number;
  /** Desplazamiento máximo a buscar (px). */
  r: number;
  /** Correlación mínima para confiar en una coincidencia. */
  minScore?: number;
  /** Distancia máxima (px) para tomar prestada la velocidad de celdas vecinas. */
  nearPx: number;
  /** Máximo de celdas a seguir (las más intensas). */
  maxCells?: number;
  /**
   * Control de calidad: si la velocidad medida difiere más que esto (px/min) de la mediana de al menos 2 vecinas
   * medidas, se toma la de las vecinas. Sin definir: no se controla.
   */
  maxDev?: number;
  /** Filtro de celdas (control de calidad): las que no pasan no se siguen ni prestan su velocidad a otras. */
  keep?: (c: Cell) => boolean;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Celdas del barrido actual con su velocidad estimada. Las que no se pueden estimar no se devuelven. */
export function trackCells(prev: Grid, cur: Grid, o: TrackOptions): Track[] {
  const cells = findCells(cur, o.thr, o.minPx).filter(o.keep ?? (() => true)).slice(0, o.maxCells ?? 40);
  const minScore = o.minScore ?? 0.5;
  const why: string[] = [];
  const scores: number[] = [];
  const measured = cells.map((c, i) => {
    let m = matchShift(prev, cur, c.box, o.r);
    // El mejor calce quedó en el borde de la búsqueda: puede ir más rápido o haber crecido de un lado. Se busca más lejos.
    if (m.edge) m = matchShift(prev, cur, c.box, Math.min(o.r * 2, o.r + 8));
    const dt = o.dtAt(c.cx, c.cy);
    scores[i] = m.score;
    why[i] = m.edge ? 'tope de búsqueda' : m.score < minScore ? `parecido ${m.score.toFixed(2)}` : dt > 0 ? '' : 'sin barrido anterior';
    return m.score >= minScore && !m.edge && dt > 0 ? { vx: m.dx / dt, vy: m.dy / dt } : null;
  });
  let good = cells.flatMap((c, i) => (measured[i] ? [{ c, v: measured[i]!, i }] : []));
  const neighbors = (c: Cell, self = -1) => good.filter((g) => g.i !== self && Math.hypot(g.c.cx - c.cx, g.c.cy - c.cy) <= o.nearPx);
  if (o.maxDev !== undefined) {
    const bad = new Set<number>();
    for (const g of good) {
      const n = neighbors(g.c, g.i);
      if (n.length < 2) continue;
      const mx = median(n.map((k) => k.v.vx)), my = median(n.map((k) => k.v.vy));
      // Una supercelda se desvía de sus vecinas (suele ir más a la izquierda en el hemisferio sur): si es fuerte y
      // su medida es muy confiable, se le cree aunque vaya distinto.
      if (g.c.max >= STRONG_DBZ && scores[g.i] >= 0.75) continue;
      if (Math.hypot(g.v.vx - mx, g.v.vy - my) > o.maxDev) {
        bad.add(g.i);
        why[g.i] = 'distinta a sus vecinas';
      }
    }
    for (const i of bad) measured[i] = null;
    good = good.filter((g) => !bad.has(g.i));
  }
  const out: Track[] = [];
  cells.forEach((c, i) => {
    const v = measured[i];
    if (v) return void out.push({ ...c, ...v, source: 'match' });
    const near = neighbors(c);
    if (!near.length) return;
    out.push({ ...c, vx: median(near.map((g) => g.v.vx)), vy: median(near.map((g) => g.v.vy)), source: 'vecinas', why: why[i] });
  });
  return out;
}

/**
 * Control de calidad de una celda: por qué parece un eco falso, o null si parece una tormenta de verdad.
 * Los ecos falsos típicos del radar son (1) rayos o franjas finas de interferencia y (2) ecos de terreno o
 * insectos/aves: manchas fuertes sin la lluvia más débil que siempre rodea a un núcleo de tormenta real.
 * (La persistencia entre barridos y los ecos quietos al lado del radar se controlan donde se conoce la historia.)
 */
export function suspiciousCell(g: Grid, c: Cell, kmPx: number): string | null {
  // Una franja de menos de ~3 km de ancho y bastante más larga: interferencia o un rayo del barrido, no una tormenta.
  const len = Math.max(c.box[2] - c.box[0], c.box[3] - c.box[1]) + 1;
  if (c.width * kmPx < 3 && len > 2.5 * c.width) return 'franja';
  // Alrededor (hasta ~10 km) tiene que haber lluvia más débil (≥ 20 dBZ) que ocupe más que el núcleo.
  const m = Math.max(2, Math.round(10 / kmPx));
  const x0 = Math.max(0, c.box[0] - m), y0 = Math.max(0, c.box[1] - m);
  const x1 = Math.min(g.w - 1, c.box[2] + m), y1 = Math.min(g.h - 1, c.box[3] + m);
  let env = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g.v[y * g.w + x] >= 20) env++;
  if (env < 1.5 * c.area) return 'aislado';
  return null;
}

/** Tendencia observada entre dos barridos: crece, se mantiene o se debilita (por máximo y por área). */
export function trendOf(now: { max: number; area: number }, before: { max: number; area: number }): 'crece' | 'igual' | 'debilita' {
  const dMax = now.max - before.max;
  const rArea = now.area / Math.max(1, before.area);
  if (dMax >= 3 || (dMax > -2 && rArea >= 1.4)) return 'crece';
  if (dMax <= -3 || (dMax < 2 && rArea <= 0.7)) return 'debilita';
  return 'igual';
}

/** Rumbo hacia el que va (0° = norte, sentido horario) en palabras: "el noreste". */
export function headingWord(deg: number): string {
  const names = ['el norte', 'el noreste', 'el este', 'el sureste', 'el sur', 'el suroeste', 'el oeste', 'el noroeste'];
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** La celda más cercana a (x, y) a menos de `maxD` px, o null. Para seguir una tormenta hacia atrás. */
export function nearestCell(cells: Cell[], x: number, y: number, maxD: number): Cell | null {
  let best: Cell | null = null;
  let bd = maxD;
  for (const c of cells) {
    const d = Math.hypot(c.cx - x, c.cy - y);
    if (d <= bd) { bd = d; best = c; }
  }
  return best;
}

/**
 * Saca las celdas que están a menos de `minD` px de otra más intensa (vienen ordenadas por máximo): son pedazos de
 * la misma tormenta y con una línea alcanza.
 */
export function dropNear<T extends Cell>(cells: T[], minD: number): T[] {
  const kept: T[] = [];
  for (const c of cells) if (!kept.some((k) => Math.hypot(k.cx - c.cx, k.cy - c.cy) < minD)) kept.push(c);
  return kept;
}

/** Diferencia entre dos ángulos (grados, 0..180). */
export const angleDiff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

export interface Uncertainty {
  /** Desvío de rumbo posible hacia cada lado (grados). */
  deg: number;
  /** Fracción de velocidad (0,3 = puede ir 30 % más lenta o más rápida). */
  speed: number;
}

/**
 * Cuánto se puede desviar una tormenta, a partir de lo que se midió (no se inventa: cuanto más difieren las medidas
 * entre sí, más ancha la zona):
 *  - base: 12° si se midió en la celda, 25° si se tomó de las vecinas;
 *  - la mitad de la diferencia entre el rumbo medido y el recorrido observado en los barridos anteriores;
 *  - un tercio de la dispersión de rumbos de las tormentas vecinas.
 * Velocidad: ±20 % más la mitad de la diferencia relativa con el recorrido observado. Topes: 10–45° y 20–50 %.
 */
export function uncertainty(o: { source: 'match' | 'vecinas'; heading: number; kmh: number; pastHeading?: number; pastKmh?: number; neighborHeadings?: number[] }): Uncertainty {
  let deg = o.source === 'match' ? 12 : 25;
  let speed = 0.2;
  if (o.pastHeading !== undefined && o.pastKmh !== undefined && o.pastKmh >= 5) {
    deg += angleDiff(o.heading, o.pastHeading) / 2;
    speed += Math.abs(o.pastKmh - o.kmh) / Math.max(o.kmh, 5) / 2;
  }
  const n = o.neighborHeadings ?? [];
  if (n.length >= 2) deg += Math.max(...n.map((h) => angleDiff(h, o.heading))) / 3;
  return { deg: Math.min(45, Math.max(10, deg)), speed: Math.min(0.5, Math.max(0.2, speed)) };
}

/**
 * Zona por donde podría pasar el núcleo hasta `minutes` (en píxeles de la grilla, y hacia abajo): una cuña con la
 * punta redondeada en la tormenta (radio r0) que se abre ±deg y llega hasta lo que recorrería un `speed` más rápido.
 */
export function conePolygon(cx: number, cy: number, vx: number, vy: number, minutes: number, u: Uncertainty, r0: number, arcSteps = 12): [number, number][] {
  const th = Math.atan2(vy, vx);
  const a = (u.deg * Math.PI) / 180;
  const far = Math.hypot(vx, vy) * minutes * (1 + u.speed) + r0;
  const pts: [number, number][] = [];
  // Atrás: medio círculo alrededor de la tormenta.
  for (let i = 0; i <= arcSteps; i++) {
    const t = th + a + Math.PI / 2 + ((Math.PI - 2 * a) * i) / arcSteps;
    pts.push([cx + r0 * Math.cos(t), cy + r0 * Math.sin(t)]);
  }
  // Adelante: el arco lejano, de un lado al otro.
  for (let i = 0; i <= arcSteps; i++) {
    const t = th - a + (2 * a * i) / arcSteps;
    pts.push([cx + far * Math.cos(t), cy + far * Math.sin(t)]);
  }
  pts.push(pts[0]);
  return pts;
}

/**
 * Marcas "a lo ancho" del recorrido estimado (en píxeles de la grilla): en cada minuto de `minutes`, una barra
 * perpendicular al movimiento, centrada donde estaría el núcleo. Mide el ancho de la tormenta (`halfW` de cada lado)
 * más lo que se podría desviar hacia los costados a esa distancia (±deg): lejos es más ancha porque es menos segura.
 */
export function frontBars(cx: number, cy: number, vx: number, vy: number, halfW: number, deg: number, minutes: number[]): { m: number; a: [number, number]; b: [number, number] }[] {
  const v = Math.hypot(vx, vy);
  if (!v) return [];
  const ux = -vy / v;
  const uy = vx / v;
  const tan = Math.tan((deg * Math.PI) / 180);
  return minutes.map((m) => {
    const x = cx + vx * m;
    const y = cy + vy * m;
    const h = halfW + v * m * tan;
    return { m, a: [x - ux * h, y - uy * h], b: [x + ux * h, y + uy * h] };
  });
}

/** Rumbo en 16 puntos, abreviado en castellano: N, NNE, NE, ENE, E… (O = oeste). */
export function headingShort(deg: number): string {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  return names[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
