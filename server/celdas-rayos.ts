/**
 * Celdas de tormenta a partir de los rayos del satélite (GLM): dónde se juntan ahora y para dónde se corrieron.
 * Sirve para encontrar la parte activa adentro de un sistema enorme, que en la imagen de nubes es una sola mancha.
 * Método y cortes de Nubento: es una estimación. El GLM ubica cada rayo con un error de unos kilómetros.
 */
export interface CeldaRayos {
  lon: number;
  lat: number;
  /** Radio aproximado de la zona con más rayos (km). */
  r: number;
  perMin: number;
  /** null: no se puede saber (celda nueva, o cambió demasiado). */
  motion: { kmh: number; heading: number } | null;
  /** Lo que midieron sus propios rayos, sin juntarlo con nada (rumbo.ts). */
  medido?: { kmh: number; heading: number } | null;
  /** Rayos de los últimos 5 min contra los 5 anteriores (logaritmo natural: menos de 0, van bajando). */
  tend?: number;
  /** Rayos por minuto que tenía hace 10 min (rumbo.ts). null: no había celda ahí. */
  antes?: number | null;
}
interface Rayo {
  lon: number;
  lat: number;
  t: number;
}
const MIN = 60_000;
const PASO = 6, SEPARAR_KM = 30, MINIMO = 10;
/** Minutos entre las dos ventanas que se comparan, y lo más rápido que se acepta (km/h). */
const ENTRE = 15;
export const VEL_MAX = 110;
const PARECIDO = 0.55;
/** Para toda la región: con 40, en un día activo quedaban afuera un tercio de las tormentas fuertes. */
const MAX = 300;

export function celdasRayos(fl: Rayo[], hasta: number): CeldaRayos[] {
  if (!fl.length) return [];
  const out: CeldaRayos[] = [];
  const kLat = 110.57;
  const todo = fl.map((f) => ({ t: hasta - f.t, lon: f.lon, lat: f.lat }));
  // Cuenta suavizada alrededor de cada casilla con rayos recientes.
  const cos = (lat: number) => Math.cos((lat * Math.PI) / 180);
  const cel = new Map<string, { lon: number; lat: number; n: number }>();
  const paso = PASO / kLat;
  for (const f of todo) {
    if (f.t > 10 * MIN) continue;
    const j = Math.round(f.lat / paso), dl = paso / cos(j * paso), i = Math.round(f.lon / dl);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const jj = j + b, dd = paso / cos(jj * paso), ii = Math.round((i * dl) / dd) + a, k = `${ii},${jj}`;
      const c = cel.get(k) ?? { lon: ii * dd, lat: jj * paso, n: 0 };
      c.n += a === 0 && b === 0 ? 1 : a === 0 || b === 0 ? 0.6 : 0.35;
      cel.set(k, c);
    }
  }
  const km = (lon: number, lat: number, f: { lon: number; lat: number }): [number, number] => [(f.lon - lon) * 111.32 * cos(lat), (f.lat - lat) * kLat];
  for (const c of [...cel.values()].sort((a, b) => b.n - a.n)) {
    if (out.some((o) => Math.hypot(...km(o.lon, o.lat, c)) < SEPARAR_KM)) continue;
    const cerca = todo.filter((f) => Math.abs(f.lat - c.lat) < 0.7).map((f) => ({ t: f.t, p: km(c.lon, c.lat, f) })).filter((f) => Math.hypot(...f.p) < 60);
    const ya = cerca.filter((f) => f.t <= 10 * MIN && Math.hypot(...f.p) <= 22);
    if (ya.length < MINIMO) continue;
    const x = ya.reduce((a, f) => a + f.p[0], 0) / ya.length, y = ya.reduce((a, f) => a + f.p[1], 0) / ya.length;
    const ds = ya.map((f) => Math.hypot(f.p[0] - x, f.p[1] - y)).sort((a, b) => a - b);
    out.push({ lon: c.lon + x / (111.32 * cos(c.lat)), lat: c.lat + y / kLat, r: Math.min(25, Math.max(8, ds[Math.floor(ds.length * 0.85)])), perMin: ya.length / 10, tend: tendencia(ya.filter((f) => f.t <= 5 * MIN).length, ya.filter((f) => f.t > 5 * MIN).length), motion: mover(cerca, x, y) });
    if (out.length >= MAX) break;
  }
  return out;
}

const tendencia = (a: number, b: number) => Math.log((a / 5 + 0.3) / (b / 5 + 0.3));

/** Corrimiento que mejor hace coincidir los rayos de ahora con los de hace 15 min, confirmado con los del medio. */
function mover(fs: { t: number; p: [number, number] }[], x: number, y: number): CeldaRayos['motion'] {
  const L = 3, N = 27;
  const mapa = (a: number, b: number) => {
    const g = new Float64Array(N * N);
    let n = 0;
    for (const f of fs) {
      if (f.t < a * MIN || f.t > b * MIN) continue;
      n++;
      const i = (f.p[0] - x) / L + (N - 1) / 2, j = (f.p[1] - y) / L + (N - 1) / 2;
      for (let u = Math.max(0, Math.ceil(i - 4)); u <= Math.min(N - 1, i + 4); u++) for (let v = Math.max(0, Math.ceil(j - 4)); v <= Math.min(N - 1, j + 4); v++) g[u * N + v] += Math.exp(-((u - i) ** 2 + (v - j) ** 2) / 4.5);
    }
    return { g, n };
  };
  const ahora = mapa(0, 10);
  const mejor = (antes: { g: Float64Array; n: number }, max: number) => {
    let top = { c: -1, dx: 0, dy: 0 };
    if (antes.n < 6) return top;
    for (let dx = -max; dx <= max; dx++) for (let dy = -max; dy <= max; dy++) {
      if (Math.hypot(dx, dy) > max) continue;
      let ab = 0, aa = 0, bb = 0;
      // Solo el centro de la celda, para que no mande la de al lado.
      for (let u = 6; u < N - 6; u++) for (let v = 6; v < N - 6; v++) {
        const a = ahora.g[u * N + v], uu = u - dx, vv = v - dy, b = uu < 0 || vv < 0 || uu >= N || vv >= N ? 0 : antes.g[uu * N + vv];
        ab += a * b;
        aa += a * a;
        bb += b * b;
      }
      const c = ab / (Math.sqrt(aa * bb) || 1);
      if (c > top.c) top = { c, dx, dy };
    }
    return top;
  };
  const a = mejor(mapa(ENTRE, ENTRE + 10), Math.floor((VEL_MAX * ENTRE) / 60 / L)), m = mejor(mapa(8, 18), 6);
  if (a.c < PARECIDO || m.c < PARECIDO) return null;
  // Los del medio tienen que estar más o menos a mitad de camino.
  if (Math.hypot(m.dx - (a.dx * 8) / ENTRE, m.dy - (a.dy * 8) / ENTRE) * L > 9) return null;
  const kmh = (Math.hypot(a.dx, a.dy) * L * 60) / ENTRE;
  return { kmh: Math.round(kmh), heading: Math.round((Math.atan2(a.dx, a.dy) * 180) / Math.PI + 360) % 360 };
}
