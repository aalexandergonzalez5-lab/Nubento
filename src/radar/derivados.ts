/**
 * Productos calculados por Nubento a partir de lo que mide el radar. Son **estimaciones**: en el mapa y en la
 * leyenda se dicen así, con la fórmula a la vista en la (i).
 *
 * Lluvia (mm/h): relación Z‑R, Z = a·R^b con Z en mm⁶/m³ (dBZ = 10·log10 Z), sobre el barrido más bajo (0,5°).
 *  - Convectiva (WSR-88D, NWS): a = 300, b = 1,4. La de uso por defecto en tormentas.
 *  - Marshall‑Palmer (1948): a = 200, b = 1,6. Lluvia estratiforme, pareja.
 *  - Tope de granizo: por encima de ~53 dBZ suele haber granizo, que devuelve mucho más eco que el agua que trae;
 *    el radar WSR-88D corta ahí la conversión para no inflar la lluvia. Se ofrece como opción (encendida).
 * Límites (van en la (i)): en banda C la lluvia fuerte atenúa la señal y lo que queda detrás de un núcleo se
 * subestima; lejos del radar el haz pasa alto; no hay corrección con pluviómetros.
 */
export type ZR = 'conv' | 'mp';

export const ZR_PARAMS: Record<ZR, { a: number; b: number; name: string; short: string }> = {
  conv: { a: 300, b: 1.4, name: 'Convectiva (WSR-88D): Z = 300·R^1,4', short: 'Convectiva' },
  mp: { a: 200, b: 1.6, name: 'Marshall‑Palmer: Z = 200·R^1,6', short: 'Marshall‑Palmer' },
};

/** dBZ desde el que se deja de sumar (posible granizo). */
export const HAIL_CAP_DBZ = 53;

/** Lo mínimo que se pinta (mm/h): menos que esto es llovizna imperceptible o ruido. */
export const RR_MIN = 0.1;
export const RR_MAX = 200;

/** Intensidad de lluvia estimada (mm/h) para una reflectividad (dBZ). */
export function rainRate(dbz: number, zr: ZR = 'conv', cap = true): number {
  const { a, b } = ZR_PARAMS[zr];
  const d = cap ? Math.min(dbz, HAIL_CAP_DBZ) : dbz;
  return Math.pow(Math.pow(10, d / 10) / a, 1 / b);
}

/** Posición (0–1) de un valor en la escala logarítmica de la leyenda de lluvia. */
export function logPos(v: number, lo = RR_MIN, hi = RR_MAX): number {
  return (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
}

/** Texto corto de una intensidad: "0,4", "12", "85". */
export function fmtRate(r: number): string {
  return r < 1 ? r.toLocaleString('es-AR', { maximumFractionDigits: 1 }) : String(Math.round(r));
}

/** Palabras de intensidad (umbrales de la OMM: 2,5, 10 y 50 mm/h). */
export function rateWord(r: number): string {
  return r < 2.5 ? 'débil' : r < 10 ? 'moderada' : r < 50 ? 'fuerte' : 'torrencial';
}

/**
 * Señal de granizo: HDR (Hail Differential Reflectivity, Aydin, Seliga y Balaji 1986), con Z y ZDR del mismo
 * barrido. La lluvia, por más fuerte que sea, tiene gotas achatadas (ZDR alto) y su Z no pasa de cierto valor
 * para cada ZDR; el granizo da Z muy alto con ZDR cerca de 0. HDR = Z − f(ZDR):
 *   f = 27 si ZDR ≤ 0 · 19·ZDR + 27 si 0 < ZDR ≤ 1,74 · 60 si ZDR > 1,74
 * HDR > 0: el eco ya no se explica con lluvia. Cuanto más alto, más clara la señal (no más probabilidad ni más
 * tamaño: eso es la POH y el MESH por tormenta, ver poh-layer.ts y server/estimar-granizo.ts).
 * Límites (van en la (i)): umbrales de banda S (los radares RMA son banda C), un error de calibración de ZDR de
 * 0,5 dB corre la señal unos 10 dB, y es solo el barrido más bajo (no hay volumen para ver en altura).
 */
export function hdr(dbz: number, zdr: number): number {
  const f = zdr <= 0 ? 27 : zdr <= 1.74 ? 19 * zdr + 27 : 60;
  return dbz - f;
}

/** Escala en que se guarda y se pinta el HDR (dB): por debajo de 0, sin señal (transparente). */
/** Con la opción "solo eco fuerte": por debajo de esto no se marca granizo (dBZ). */
export const HAIL_MIN_DBZ = 45;

export const HDR_RANGE: [number, number] = [0, 40];
export const HDR_STEPS = 256;

/**
 * Granizo con contexto: los escalones guardados son dos escalas pegadas. 0…255: la reflectividad (gris, de fondo),
 * de CTX_DBZ[0] a CTX_DBZ[1]; 256…511: la señal de granizo (HDR). Así el «máximo» del mosaico y del alejar
 * prefiere siempre la señal de granizo sobre el gris.
 */
export const CTX_DBZ: [number, number] = [15, 65];

export function hailWord(h: number): string {
  return h < 10 ? 'señal débil de granizo' : h < 21 ? 'señal moderada de granizo' : 'señal fuerte de granizo';
}

/** Mediana de los vecinos válidos (3×3) de cada píxel; NaN si el píxel no tiene dato o hay menos de 3 vecinos. */
function median3(v: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(v.length).fill(NaN);
  const buf: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (Number.isNaN(v[i])) continue;
      buf.length = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const u = v[ny * w + nx];
          if (!Number.isNaN(u)) buf.push(u);
        }
      if (buf.length < 3) continue;
      buf.sort((a, b) => a - b);
      out[i] = buf[buf.length >> 1];
    }
  return out;
}

/** Promedio de los vecinos válidos (3×3) de cada píxel con dato; `lin`: promedia en unidades lineales (dBZ → Z). */
function mean3(v: Float32Array, w: number, h: number, lin = false): Float32Array {
  const out = new Float32Array(v.length).fill(NaN);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (Number.isNaN(v[i])) continue;
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const u = v[ny * w + nx];
          if (Number.isNaN(u)) continue;
          s += lin ? Math.pow(10, u / 10) : u;
          n++;
        }
      out[i] = lin ? 10 * Math.log10(s / n) : s / n;
    }
  return out;
}

/**
 * Campo de HDR de una tesela (dB; NaN = sin dato o por debajo de `minZ`). ZDR píxel a píxel es muy ruidoso y
 * daba puntitos sueltos: antes se suaviza (ZDR con la mediana 3×3, que saca los picos; Z promediada en unidades
 * lineales) y el HDR resultante se promedia otra vez 3×3. Así la señal sale como zonas continuas dentro del
 * núcleo, ~3–5 km, que es la escala real de una zona de granizo, en vez de píxeles aislados de 1 km.
 */
export function hdrField(z: Float32Array, d: Float32Array, w: number, h: number, minZ = -Infinity): Float32Array {
  const zs = mean3(z, w, h, true);
  const ds = median3(d, w, h);
  const raw = new Float32Array(z.length).fill(NaN);
  for (let i = 0; i < raw.length; i++) if (zs[i] >= minZ && !Number.isNaN(ds[i])) raw[i] = hdr(zs[i], ds[i]);
  return mean3(raw, w, h);
}

/** Milímetros acumulados, en texto: "0,8", "4,5", "37". */
export function fmtMm(v: number): string {
  return v < 10 ? v.toLocaleString('es-AR', { maximumFractionDigits: 1 }) : String(Math.round(v));
}

/** Palabras del acumulado (las mismas que la escala): poco < 5 mm ≤ moderado < 20 ≤ mucho < 50 ≤ extremo. */
export function accWord(v: number): string {
  return v < 5 ? 'poco' : v < 20 ? 'moderado' : v < 50 ? 'mucho' : 'extremo';
}

/**
 * Rotación (AzShear, cizalladura azimutal): cuánto cambia la velocidad Doppler de un costado al otro, mirado desde
 * el radar, (1/r)·∂V/∂θ en s⁻¹. Un par «se acerca / se aleja» pegado es una rotación; esto lo convierte en un número.
 * Método: plano de mínimos cuadrados (LLSD, como el WDSS‑II / MRMS de EE. UU.) en 3×3 píxeles (~3,5 km), y el
 * gradiente proyectado sobre la dirección azimutal de cada punto.
 *
 * Hemisferio sur: la rotación ciclónica (la de los mesociclones) gira en sentido HORARIO, y da AzShear NEGATIVO.
 * Se guarda en 10⁻³ s⁻¹ con el signo cambiado: positivo = ciclónica. Con `both`, el valor absoluto (las dos).
 * Límites (van en la (i)): es el barrido más bajo (0,5°) y una grilla de ~1,2 km, más gruesa que la de un tornado;
 * la velocidad viene sin filtrar y puede estar plegada (aliasing): los saltos de más de ROT_FOLD m/s entre vecinos se
 * descartan y el resultado pasa por una mediana 3×3 para sacar puntos sueltos.
 */
/**
 * Escala de la rotación y la divergencia, calibrada contra MRMS (EE. UU.) en docs/validacion-rotacion.md: con la
 * grilla de ~1,2 km de WebMet los tornados probados dan picos de 1 a 7 × 10⁻³ s⁻¹ (MRMS: 11 a 39), así que la escala vieja
 * (3 a 25, «fuerte» desde 10) casi nunca pasaba de «moderada». En 14 barridos de 4 tornados: ≥ 3, uno de cada cuatro
 * píxeles sin rotación en MRMS cerca; ≥ 4, 9 %; ≥ 6, 10 %, y ≥ 8 casi no aparece.
 */
export const ROT_RANGE: [number, number] = [3, 12];
/** Cortes de las palabras (10⁻³ s⁻¹): débil, moderada, fuerte, muy fuerte. Ver ROT_RANGE. */
export const ROT_WORDS = [3, 4, 6, 8] as const;
/** Diferencia con el píxel central (m/s) a partir de la cual el vecino se toma como plegado o ruido. */
export const ROT_FOLD = 18;
/**
 * Tesela ruidosa: si más de esta parte de sus píxeles con dato da ≥ ROT_WORDS[1] (4), es ruido o interferencia y no
 * se pinta. Medido (docs/validacion-rotacion.md): en tornados de EE. UU. y barridos normales de RMA1 y AR7, como
 * mucho 1,5 % (rotación) y 2,3 % (divergencia); en un barrido de AR7 con interferencia (rayos radiales), 4,3–6,9 % y
 * 12–14 %. Con menos de ROT_NOISE_MIN_PX píxeles con dato no se decide.
 */
export const ROT_NOISE_FRAC = { az: 0.03, div: 0.06 } as const;
const ROT_NOISE_MIN_PX = 500;
/** Cerca del radar la geometría es inestable (r chico): no se calcula. */
const ROT_MIN_KM = 6;
/** Con «solo con eco»: Z mínima (dBZ) para calcular (sin eco, la velocidad es ruido). */
export const ROT_MIN_DBZ = 15;

export interface TileGeo {
  z: number;
  x: number;
  y: number;
  lat: number;
  lon: number;
}

/**
 * `mode`: 'az' (AzShear, rotación) o 'div' (divergencia radial, ∂V/∂r: cuánto cambia la velocidad a lo largo del haz).
 * Divergencia positiva = el aire se abre (sale de la tormenta hacia los dos lados del haz): la firma de un reventón o
 * del frente de ráfagas cerca del suelo. Solo se guarda la divergencia (lo negativo, convergencia, no se pinta).
 */
export function azShearField(v: Float32Array, zdbz: Float32Array | null, w: number, h: number, g: TileGeo, minZ = -Infinity, both = false, mode: 'az' | 'div' = 'az'): Float32Array {
  const out = new Float32Array(v.length).fill(NaN);
  const n = w * 2 ** g.z;
  const lonOf = (px: number) => ((g.x * w + px + 0.5) / n) * 360 - 180;
  const latOf = (py: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (g.y * h + py + 0.5)) / n))) * 180) / Math.PI;
  const cosR = Math.cos((g.lat * Math.PI) / 180);
  // La Z puede ser de unos minutos antes o después (otro volumen): se usa el máximo de 5×5 (~±2,5 km) como máscara.
  const zm = zdbz ? max5(zdbz, w, h) : null;
  for (let y = 0; y < h; y++) {
    const lat = latOf(y);
    const pm = (40075016 * Math.cos((lat * Math.PI) / 180)) / n; // metros por píxel
    const north = (lat - g.lat) * 110.57;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const vc = v[i];
      if (Number.isNaN(vc)) continue;
      if (zm && !(zm[i] >= minZ)) continue;
      const east = (lonOf(x) - g.lon) * 111.32 * cosR;
      const r = Math.hypot(east, north);
      if (r < ROT_MIN_KM) continue;
      // Plano V = a + b·dx + c·dy con los vecinos válidos (centrados).
      let k = 0, sx = 0, sy = 0, sv = 0;
      const ox: number[] = [], oy: number[] = [], ov: number[] = [];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const u = v[ny * w + nx];
          if (Number.isNaN(u) || Math.abs(u - vc) > ROT_FOLD) continue;
          ox.push(dx); oy.push(dy); ov.push(u);
          sx += dx; sy += dy; sv += u; k++;
        }
      if (k < 6) continue;
      const mx = sx / k, my = sy / k, mv = sv / k;
      let sxx = 0, syy = 0, sxy = 0, sxv = 0, syv = 0;
      for (let j = 0; j < k; j++) {
        const a = ox[j] - mx, b = oy[j] - my, c = ov[j] - mv;
        sxx += a * a; syy += b * b; sxy += a * b; sxv += a * c; syv += b * c;
      }
      const det = sxx * syy - sxy * sxy;
      if (det < 1e-6) continue;
      const gx = (sxv * syy - syv * sxy) / det / pm; // ∂V/∂este (s⁻¹)
      const gy = -((syv * sxx - sxv * sxy) / det) / pm; // ∂V/∂norte (la fila crece hacia el sur)
      // Dirección en que crece el azimut (horario, visto desde arriba): (norte, −este)/r.
      if (mode === 'div') {
        // Dirección en que se aleja del radar: (este, norte)/r.
        const dv = ((gx * east + gy * north) / r) * 1000;
        if (dv > 0) out[i] = dv;
        continue;
      }
      out[i] = (-(gx * north - gy * east) / r) * 1000;
    }
  }
  // Se mide el ruido sobre la ciclónica ya suavizada (así se calibró); con «las dos», se pinta el valor absoluto.
  const cyc = median3(out, w, h);
  if (noisy(cyc, mode)) return cyc.fill(NaN);
  if (mode === 'div' || !both) return cyc;
  for (let i = 0; i < out.length; i++) out[i] = Math.abs(out[i]);
  return median3(out, w, h);
}

/** ¿La tesela es ruido o interferencia? Ver ROT_NOISE_FRAC. */
function noisy(f: Float32Array, mode: 'az' | 'div'): boolean {
  let n = 0, hi = 0;
  for (const u of f) {
    if (Number.isNaN(u)) continue;
    n++;
    if (u >= ROT_WORDS[1]) hi++;
  }
  return n >= ROT_NOISE_MIN_PX && hi > ROT_NOISE_FRAC[mode] * n;
}

/** Máximo de los vecinos 5×5 (NaN se ignora). */
function max5(v: Float32Array, w: number, h: number): Float32Array {
  const row = new Float32Array(v.length).fill(NaN);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = NaN;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const u = v[y * w + nx];
        if (!(u <= m)) m = Number.isNaN(u) ? m : u;
      }
      row[y * w + x] = m;
    }
  const out = new Float32Array(v.length).fill(NaN);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = NaN;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const u = row[ny * w + x];
        if (!(u <= m)) m = Number.isNaN(u) ? m : u;
      }
      out[y * w + x] = m;
    }
  return out;
}

/** Escala de la velocidad relativa a la tormenta (m/s), la misma que la velocidad. */
export const SRV_RANGE: [number, number] = [-30, 30];

/**
 * Velocidad relativa a la tormenta (SRV): a la velocidad Doppler se le resta lo que aporta el movimiento de las
 * tormentas en la dirección del haz. `motion`: [hacia el este, hacia el norte] en m/s. Queda el viento de la tormenta
 * «vista desde ella»: un giro aparece como un par se acerca / se aleja pegado, sin el sesgo del desplazamiento.
 */
export function srvField(v: Float32Array, w: number, h: number, g: TileGeo, motion: [number, number]): Float32Array {
  const out = new Float32Array(v.length).fill(NaN);
  const n = w * 2 ** g.z;
  const cosR = Math.cos((g.lat * Math.PI) / 180);
  for (let y = 0; y < h; y++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (g.y * h + y + 0.5)) / n))) * 180) / Math.PI;
    const north = (lat - g.lat) * 110.57;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (Number.isNaN(v[i])) continue;
      const east = ((((g.x * w + x + 0.5) / n) * 360 - 180) - g.lon) * 111.32 * cosR;
      const r = Math.hypot(east, north);
      if (r < 0.5) continue;
      out[i] = v[i] - (motion[0] * east + motion[1] * north) / r;
    }
  }
  return out;
}

/**
 * Palabras de la divergencia (10⁻³ s⁻¹, orientativas). Mismos cortes que la rotación: con los mismos datos, la grilla
 * de ~1,2 km la achata igual o más (medido, docs/validacion-rotacion.md). No hay referencia de EE. UU. para compararla.
 */
export function divWord(s: number): string {
  const [, m, f, mf] = ROT_WORDS;
  return s < m ? 'divergencia débil' : s < f ? 'divergencia moderada' : s < mf ? 'divergencia fuerte: posibles ráfagas' : 'divergencia muy fuerte: posible reventón';
}

/** Palabras de la rotación (10⁻³ s⁻¹, orientativas; calibradas con MRMS para la grilla de WebMet: ver ROT_RANGE). */
export function rotWord(s: number): string {
  const [, m, f, mf] = ROT_WORDS;
  return s < m ? 'rotación débil' : s < f ? 'rotación moderada' : s < mf ? 'rotación fuerte' : 'rotación muy fuerte';
}
