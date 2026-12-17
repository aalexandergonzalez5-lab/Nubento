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
