/**
 * Control de calidad de los ecos para los acumulados de lluvia. Con la versión filtrada de WebMet igual quedan ecos
 * que no son lluvia y que en una suma de horas pesan mucho, porque aparecen en todos los barridos:
 *
 *  1. Ecos fijos (terreno: sierras, edificios, antenas): siempre en el mismo lugar; lo que deja el filtro de WebMet
 *     aparece y desaparece de un barrido al otro. La lluvia llega, dura un rato y se va. Se mide con la historia de
 *     cada píxel (`clutterMask`).
 *  2. Franjas de interferencia (señales de Wi‑Fi/RLAN, el sol): rayos finos y largos que salen del radar, débiles.
 *     Se miden en cada barrido por la forma de cada mancha (`dropStreaks`).
 *  3. Puntitos sueltos de uno o dos píxeles, débiles: ruido.
 *
 * Todo es una estimación con reglas simples. No se inventa lluvia: solo se deja de sumar lo que parece eco falso.
 */

/** Con menos barridos mirados que esto no se decide si un eco es fijo. */
export const CLUTTER_MIN_SCANS = 12;
/** Eco que titila: presente en al menos esta parte de los barridos… */
export const FLICKER_PRESENCE = 0.3;
/** …y que aparece o desaparece al menos en esta parte de los pasos de un barrido al siguiente… */
export const FLICKER_RATE = 0.2;
/** …y débil o moderado en promedio (dBZ). */
export const FLICKER_MAX_DBZ = 40;
/** Eco quieto y parejo (solo con un día de historia): presente en casi todos los barridos y con poco desvío (dB). */
export const STEADY_PRESENCE = 0.85;
export const STEADY_STD_DB = 4;

export interface EchoHistory {
  /** Barridos con eco en cada píxel, suma y suma de cuadrados de sus dBZ. */
  cnt: Uint16Array;
  s1: Float32Array;
  s2: Float32Array;
  /** Veces que el píxel pasó de con eco a sin eco o al revés, entre barridos seguidos. */
  flips: Uint16Array;
  /** Barridos mirados. */
  n: number;
  W: number;
  H: number;
  /** Si la historia es de un día entero: ahí también se marca el eco quieto y parejo. */
  steady: boolean;
}

/**
 * Marca los píxeles con eco fijo según su historia. El eco de terreno que deja el filtro de WebMet titila: aparece y
 * desaparece de un barrido al otro (en las sierras de Córdoba, el 17/12/2026, mediana 0,38 cambios por paso). La
 * lluvia llega, dura y se va (mediana 0,03). Con un día de historia también se marca lo que está casi siempre con la
 * misma fuerza. Se agranda un píxel alrededor, porque el borde de un eco fijo aparece y desaparece.
 */
export function clutterMask(h: EchoHistory): Uint8Array {
  const { cnt, s1, s2, flips, n, W, H } = h;
  const m = new Uint8Array(W * H);
  if (n < CLUTTER_MIN_SCANS) return m;
  const core = new Uint8Array(W * H);
  let any = false;
  for (let i = 0; i < W * H; i++) {
    const c = cnt[i];
    if (c < FLICKER_PRESENCE * n) continue;
    const mean = s1[i] / c;
    const flicker = flips[i] >= FLICKER_RATE * (n - 1) && mean <= FLICKER_MAX_DBZ;
    const steady = h.steady && c >= STEADY_PRESENCE * n && s2[i] / c - mean * mean <= STEADY_STD_DB * STEADY_STD_DB;
    if (flicker || steady) {
      core[i] = 1;
      any = true;
    }
  }
  if (!any) return m;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!core[y * W + x]) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < W && yy < H && cnt[yy * W + xx] > 0) m[yy * W + xx] = 1;
        }
    }
  return m;
}

/** Presencia de eco de un barrido, un bit por píxel. */
export function presenceBits(dbz: Float32Array): Uint8Array {
  const b = new Uint8Array((dbz.length + 7) >> 3);
  for (let i = 0; i < dbz.length; i++) if (!Number.isNaN(dbz[i])) b[i >> 3] |= 1 << (i & 7);
  return b;
}

/** Cambios de con eco a sin eco (o al revés) por píxel, entre barridos seguidos (`seq` en orden de hora; null = sin eco). */
export function countFlips(seq: (Uint8Array | null)[], size: number): Uint16Array {
  const f = new Uint16Array(size);
  const zero = new Uint8Array((size + 7) >> 3);
  for (let k = 1; k < seq.length; k++) {
    const a = seq[k - 1] ?? zero, b = seq[k] ?? zero;
    for (let j = 0; j < a.length; j++) {
      const x = a[j] ^ b[j];
      if (!x) continue;
      for (let bit = 0; bit < 8; bit++) if (x & (1 << bit)) f[(j << 3) + bit]++;
    }
  }
  return f;
}

export interface StreakOpts {
  /** Posición del radar en píxeles de la tesela (puede estar afuera). */
  rx: number;
  ry: number;
  /** Km por píxel. */
  kmPx: number;
}

/**
 * Borra (pone NaN) en un barrido las manchas que parecen ruido o interferencia, y devuelve cuántos píxeles borró.
 * `dbz`: dBZ por píxel, NaN sin eco. Una mancha es interferencia si es larga y fina (largo ≥ 3,5 veces el ancho,
 * ancho ≤ 6 km, largo ≥ 15 km), apunta al radar (±10°) y es débil (máximo ≤ 40 dBZ). Ruido: menos de 6 km² y
 * máximo < 35 dBZ.
 */
export function dropStreaks(dbz: Float32Array, W: number, H: number, o: StreakOpts): number {
  const lab = new Int32Array(W * H).fill(-1);
  const stack: number[] = [];
  const members: number[] = [];
  let dropped = 0;
  for (let s = 0; s < W * H; s++) {
    if (lab[s] !== -1 || Number.isNaN(dbz[s])) continue;
    members.length = 0;
    lab[s] = s;
    stack.push(s);
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, max = -Infinity;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const x = i % W, y = (i - x) / W;
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (dbz[i] > max) max = dbz[i];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx;
          if (lab[j] === -1 && !Number.isNaN(dbz[j])) {
            lab[j] = s;
            stack.push(j);
          }
        }
    }
    const n = members.length;
    const areaKm2 = n * o.kmPx * o.kmPx;
    let bad = areaKm2 < 6 && max < 35;
    if (!bad && n >= 3 && max <= 40) {
      const cx = sx / n, cy = sy / n;
      const a = sxx / n - cx * cx + 1 / 12, b = syy / n - cy * cy + 1 / 12, c = sxy / n - cx * cy;
      const tr = (a + b) / 2, d = Math.sqrt(((a - b) / 2) ** 2 + c * c);
      const l1 = tr + d, l2 = Math.max(tr - d, 1e-6);
      const len = 4 * Math.sqrt(l1) * o.kmPx, wid = 4 * Math.sqrt(l2) * o.kmPx;
      if (len >= 15 && wid <= 6 && len >= 3.5 * wid) {
        const axis = 0.5 * Math.atan2(2 * c, a - b);
        const radial = Math.atan2(cy - o.ry, cx - o.rx);
        let diff = Math.abs(axis - radial) % Math.PI;
        if (diff > Math.PI / 2) diff = Math.PI - diff;
        if (diff <= (10 * Math.PI) / 180) bad = true;
      }
    }
    if (bad) {
      for (const i of members) dbz[i] = NaN;
      dropped += n;
    }
  }
  return dropped;
}

/** Cómo buscar los huecos del filtro: en Z (la referencia es el mismo dato) o en ZDR (la referencia es la Z). */
export interface HoleOpts {
  /** dBZ de la referencia para que un píxel vacío pueda rellenarse. */
  minDbz: number;
  /** dBZ que tiene que alcanzar la mancha: es un núcleo, no llovizna. */
  coreDbz: number;
  /** Parte del borde con dato filtrado (rodeado, no suelto). */
  enclosed: number;
  /** Valor filtrado mínimo que cuenta como borde con dato (Z: lluvia; ZDR: cualquiera). */
  edgeMin: number;
}

/** Z 0,5° y Z máx. */
export const HOLES_Z: HoleOpts = { minDbz: 20, coreDbz: 30, enclosed: 0.6, edgeMin: 20 };
/** ZDR: el filtro saca casi todo el eco débil (ahí el ZDR no sirve), así que solo dentro de los núcleos. */
export const HOLES_ZDR: HoleOpts = { minDbz: 35, coreDbz: 45, enclosed: 0.5, edgeMin: -Infinity };

/**
 * El filtro de WebMet borra a veces el núcleo más fuerte de una tormenta (en el granizo la señal se parece a la de un
 * eco falso) y deja un agujero en medio. Busca esos agujeros: píxeles vacíos en `filt` con dato en `raw` (sin
 * filtrar) y reflectividad `ref` ≥ minDbz, que forman una mancha que llega a coreDbz y está casi rodeada de dato
 * filtrado. Un eco de terreno suelto, lejos de la lluvia, no se rellena. `ref`: la Z (para Z, el mismo `raw`).
 * Devuelve la máscara de píxeles a rellenar con el valor sin filtrar.
 */
export function coreHoles(filt: Float32Array, raw: Float32Array, W: number, H: number, ref: Float32Array = raw, o: HoleOpts = HOLES_Z): Uint8Array {
  const out = new Uint8Array(W * H);
  const seen = new Uint8Array(W * H);
  const cand = (i: number) => Number.isNaN(filt[i]) && !Number.isNaN(raw[i]) && ref[i] >= o.minDbz;
  const stack: number[] = [];
  const members: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || !cand(s)) continue;
    members.length = 0;
    seen[s] = 1;
    stack.push(s);
    let max = -Infinity, edge = 0, rain = 0;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      if (ref[i] > max) max = ref[i];
      const x = i % W, y = (i - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (cand(j)) {
          if (!seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
          continue;
        }
        edge++;
        if (filt[j] >= o.edgeMin) rain++;
      }
    }
    if (max >= o.coreDbz && edge > 0 && rain / edge >= o.enclosed) for (const i of members) out[i] = 1;
  }
  return out;
}
