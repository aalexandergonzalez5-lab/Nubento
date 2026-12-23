/**
 * De los campos del modelo a la carta. Los frentes se buscan como en Hewson (1998) y Berry, Reeder y Jakob (2011): en la
 * temperatura potencial de bulbo húmedo a 850 hPa (~1500 m), que junta calor y humedad, un frente es el borde cálido de una
 * franja donde el aire cambia rápido. Los umbrales son criterio de Nubento para esta grilla (docs/sinoptica.md).
 */
import { mixingRatio, thetaE } from '../modelos/calc.ts';
import { CHORRO_MS, distanciaA, type CartaHora, type CartaLineas, type Centro, type Frente, type TipoFrente } from '../../../shared/sinoptica.ts';
import { en, gradiente, latDe, lineas, lonDe, N, NI, NJ, PASO, suavizar } from './grilla.ts';

/** Presión al mar y del suelo (hPa), bulbo húmedo potencial (K) y viento (m/s) a 850 hPa, y viento a 250 hPa (m/s). */
export interface Campos {
  mar: Float32Array;
  suelo: Float32Array;
  tw: Float32Array;
  u: Float32Array;
  v: Float32Array;
  chorro: Float32Array;
}

/** Equivalente potencial → bulbo húmedo potencial: el aire saturado a 1000 hPa que da ese mismo valor. */
const TABLA = Array.from({ length: 181 }, (_, i) => {
  const t = -45 + i / 2, es = 6.112 * Math.exp((17.67 * t) / (t + 243.5));
  return thetaE(t + 273.15, (622 * es) / (1000 - es), 1000);
});
export function bulboHumedo(te: number): number {
  let a = 0, b = TABLA.length - 1;
  if (!(te > TABLA[a])) return -45 + 273.15;
  if (te >= TABLA[b]) return 45 + 273.15;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (TABLA[m] <= te) a = m;
    else b = m;
  }
  return 273.15 - 45 + (a + (te - TABLA[a]) / (TABLA[b] - TABLA[a])) / 2;
}
/** Bulbo húmedo potencial a 850 hPa con la temperatura (K) y la humedad específica (kg/kg). */
export const twDe = (t: Float32Array, q: Float32Array) => t.map((x, i) => bulboHumedo(thetaE(x, Math.max(0.01, mixingRatio(q[i])), 850)));

/** Suavizado del bulbo húmedo: ~120 km. */
const SUAVE = 9;
/** Cuánto se tiene que doblar el cambio en el borde cálido (K/m²) y cuánto cambia el aire en la franja (K/m). */
const TFP_MIN = 0.9e-11, ZONA_MIN = 1.5e-5;
/** Franja que se mira detrás del borde cálido (m). */
const DETRAS = [80_000, 160_000, 240_000, 320_000];
/** Con menos presión que esta el suelo está cerca o arriba de los 850 hPa: ahí el nivel no existe. */
const SUELO_MIN = 890;
export const LARGO_MIN_KM = 500;
/** Cerca de un frente que marcó un meteorólogo alcanza con menos. */
const FLOJO = 0.5;
/** Aire frío avanzando a más de esto (m/s): frente frío; cálido avanzando: cálido; en el medio, estacionario. */
const AVANZA = 2;
/** Entre los trópicos el contraste es de humedad, no de masas de aire. */
const NORTE = -18, SUR = -63;

const M_GRADO = 111_320;
const aGeo = ([x, y]: [number, number]): [number, number] => [lonDe(0) + x * PASO, latDe(0) - y * PASO];
const km = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180), a[1] - b[1]) * 111.32;
export const largo = (p: [number, number][]) => p.reduce((s, x, i) => (i ? s + km(p[i - 1], x) : 0), 0);
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Media móvil de los puntos (los extremos quedan) y uno cada ~40 km. */
export function alisar(p: [number, number][], veces = 4): [number, number][] {
  let q = p;
  for (let k = 0; k < veces; k++) q = q.map((x, i) => (i === 0 || i === q.length - 1 ? x : [(q[i - 1][0] + 2 * x[0] + q[i + 1][0]) / 4, (q[i - 1][1] + 2 * x[1] + q[i + 1][1]) / 4]));
  const out = [q[0]];
  for (const x of q.slice(1, -1)) if (km(out[out.length - 1], x) >= 40) out.push(x);
  out.push(q[q.length - 1]);
  return out.map(([x, y]) => [r2(x), r2(y)]);
}

export function frentes(c: Pick<Campos, 'tw' | 'u' | 'v' | 'suelo'>, flojo = false): Frente[] {
  const pide = flojo ? FLOJO : 1;
  const tw = suavizar(c.tw, SUAVE), [gx, gy] = gradiente(tw);
  const mag = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    mag[i] = Math.hypot(gx[i], gy[i]);
    nx[i] = gx[i] / (mag[i] || 1);
    ny[i] = gy[i] / (mag[i] || 1);
  }
  // Parámetro térmico del frente: cuánto afloja el cambio yendo hacia el aire cálido. Es máximo en el borde.
  const [mx, my] = gradiente(mag);
  const tfp = suavizar(mx.map((x, i) => -(x * nx[i] + my[i] * ny[i])), 2);
  const [tx, ty] = gradiente(tfp);
  const borde = tx.map((x, i) => x * nx[i] + ty[i] * ny[i]);
  const us = suavizar(c.u, 4), vs = suavizar(c.v, 4);

  const out: Frente[] = [];
  for (const l of lineas(borde, 0)) {
    const g = l.map(aGeo);
    const ok = l.map(([x, y], i) => {
      const [, lat] = g[i];
      if (lat > NORTE || lat < SUR || x < 2 || x > NI - 3) return false;
      if (en(tfp, x, y) < TFP_MIN * pide || en(c.suelo, x, y) < SUELO_MIN) return false;
      const a = en(nx, x, y), b = en(ny, x, y), h = Math.hypot(a, b) || 1, cos = Math.cos((lat * Math.PI) / 180);
      const zona = DETRAS.map((d) => [x - ((a / h) * d) / (M_GRADO * cos * PASO), y + ((b / h) * d) / (M_GRADO * PASO)] as const);
      // Si detrás está la cordillera, el cambio es por el relieve y no por un frente.
      return zona.every(([x, y]) => en(c.suelo, x, y) >= SUELO_MIN) && Math.max(...zona.map(([x, y]) => en(mag, x, y))) >= ZONA_MIN * pide;
    });
    // Huecos de hasta tres puntos no cortan la línea.
    for (let i = 0; i < ok.length; ) {
      if (!ok[i]) {
        i++;
        continue;
      }
      let f = i;
      for (let j = i + 1; j < ok.length && j - f <= 4; j++) if (ok[j]) f = j;
      if (f - i >= 4 && largo(g.slice(i, f + 1)) >= LARGO_MIN_KM * pide) out.push(...tipos(l.slice(i, f + 1), g.slice(i, f + 1), nx, ny, us, vs));
      i = f + 1;
    }
  }
  return limpiar(out);
}

/** Sin rulos y sin dos líneas para el mismo frente: queda la más larga. */
function limpiar(fs: Frente[]): Frente[] {
  const out: Frente[] = [];
  for (const f of fs.map((f) => ({ f, l: largo(f.p) })).sort((a, b) => b.l - a.l)) {
    if (km(f.f.p[0], f.f.p.at(-1)!) < 0.6 * f.l) continue;
    const pegados = f.f.p.filter(([x, y]) => out.some((o) => distanciaA(o.p, x, y).km < 250)).length;
    // Los tramos de un mismo frente se tocan solo en la punta.
    if (pegados > 0.6 * f.f.p.length) continue;
    out.push(f.f);
  }
  return out;
}

/** Un frente no aparece una hora suelta: queda si la mayor parte también está en alguna de las dos horas de al lado. */
export function persistentes(hs: CartaHora[]): CartaHora[] {
  const esta = (f: Frente, h?: CartaHora) => !!h && f.p.filter(([x, y]) => h.frentes.some((o) => distanciaA(o.p, x, y).km < 150)).length > f.p.length / 2;
  return hs.map((h, i) => ({ ...h, frentes: h.frentes.filter((f) => [hs[i - 2], hs[i - 1], hs[i + 1], hs[i + 2]].filter((x) => esta(f, x)).length >= 2) }));
}

/** Parte una línea en frío, cálido o estacionario según hacia dónde empuja el viento, sin tramos cortos. */
function tipos(l: [number, number][], g: [number, number][], nx: Float32Array, ny: Float32Array, u: Float32Array, v: Float32Array): Frente[] {
  const av = l.map(([x, y]) => (en(u, x, y) * en(nx, x, y) + en(v, x, y) * en(ny, x, y)) / (Math.hypot(en(nx, x, y), en(ny, x, y)) || 1));
  const R = 5, s = av.map((_, i) => {
    const w = av.slice(Math.max(0, i - R), i + R + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
  const clase = (x: number): TipoFrente => (x > AVANZA ? 'frio' : x < -AVANZA ? 'caliente' : 'quieto');
  let tr: { k: TipoFrente; a: number; b: number }[] = [];
  s.forEach((x, i) => {
    const k = clase(x), z = tr.at(-1);
    if (z?.k === k) z.b = i;
    else tr.push({ k, a: i, b: i });
  });
  // El tramo más corto se suma al vecino más largo hasta que todos midan lo suficiente.
  const lg = (t: { a: number; b: number }) => largo(g.slice(t.a, t.b + 2));
  while (tr.length > 1) {
    const i = tr.reduce((m, t, n) => (lg(t) < lg(tr[m]) ? n : m), 0);
    if (lg(tr[i]) >= 350) break;
    const v2 = !tr[i - 1] ? tr[i + 1] : !tr[i + 1] ? tr[i - 1] : lg(tr[i - 1]) >= lg(tr[i + 1]) ? tr[i - 1] : tr[i + 1];
    tr[i].k = v2.k;
    tr = tr.reduce<typeof tr>((o, t) => {
      const z = o.at(-1);
      if (z?.k === t.k) z.b = t.b;
      else o.push(t);
      return o;
    }, []);
  }
  // El aire cálido a la izquierda del recorrido, siempre.
  const m = l.length >> 1, d = [g[Math.min(g.length - 1, m + 2)][0] - g[Math.max(0, m - 2)][0], g[Math.min(g.length - 1, m + 2)][1] - g[Math.max(0, m - 2)][1]];
  const izq = d[0] * en(ny, ...l[m]) - d[1] * en(nx, ...l[m]) > 0;
  return tr.map((t) => {
    const p = alisar(g.slice(t.a, Math.min(g.length, t.b + 2)));
    return { k: t.k, p: izq ? p : p.reverse() };
  });
}

const RADIO = 10;
/** Centros de alta (A) y baja (B): el más extremo en ~500 km a la redonda y que se despegue de lo que lo rodea. */
export function centros(mar: Float32Array, suelo: Float32Array): Centro[] {
  const p = suavizar(mar, 5), out: Centro[] = [];
  for (let j = RADIO; j < NJ - RADIO; j++) for (let i = RADIO; i < NI - RADIO; i++) {
    const c = j * NI + i, x = p[c];
    // En la montaña la presión al nivel del mar es una cuenta, no una medida.
    if (suelo[c] < 850) continue;
    let alto = true, bajo = true, sum = 0, n = 0;
    const ancho = Math.round(RADIO / Math.cos((latDe(j) * Math.PI) / 180));
    for (let dj = -RADIO; dj <= RADIO && (alto || bajo); dj++) for (let di = -ancho; di <= ancho; di++) {
      const f = Math.hypot(dj / RADIO, di / ancho), ii = i + di;
      if (f > 1 || !f || ii < 0 || ii >= NI) continue;
      const y = p[c + dj * NI + di];
      if (y >= x) alto = false;
      if (y <= x) bajo = false;
      if (f > 0.85) (sum += y), n++;
    }
    if ((alto || bajo) && Math.abs(sum / n - x) >= 1.5) out.push({ k: alto ? 'A' : 'B', lon: r2(lonDe(i)), lat: r2(latDe(j)), hPa: Math.round(mar[c]) });
  }
  return out;
}

export function lineasDe(c: Pick<Campos, 'mar' | 'chorro'>, poligonos: (a: Float32Array, v: number) => [number, number][][]): CartaLineas {
  const p = suavizar(c.mar, 5), isobaras: CartaLineas['isobaras'] = [];
  let a = Infinity, b = -Infinity;
  for (const x of p) (a = Math.min(a, x)), (b = Math.max(b, x));
  const fino = (l: [number, number][]) => l.filter((_, i) => i % 2 === 0 || i === l.length - 1).map(aGeo).map(([x, y]): [number, number] => [r2(x), r2(y)]);
  for (let h = Math.ceil(a / 4) * 4; h <= b; h += 4) for (const l of lineas(p, h)) if (l.length >= 14) isobaras.push({ hPa: h, p: fino(l) });
  const w = suavizar(c.chorro, 2);
  const chorro = CHORRO_MS.map((v, n) => ({ n, p: poligonos(w, v).filter((r) => r.length >= 10).map(fino) })).filter((x) => x.p.length);
  return { isobaras, chorro };
}

/** Los campos de una hora entre dos pasos del modelo. */
export function entre(a: Campos, b: Campos, f: number): Campos {
  if (!f) return a;
  const m = (k: keyof Campos) => a[k].map((x, i) => x + (b[k][i] - x) * f);
  return { mar: m('mar'), suelo: a.suelo, tw: m('tw'), u: m('u'), v: m('v'), chorro: m('chorro') };
}

export const cartaHora = (t: number, c: Campos): CartaHora => ({ t, frentes: frentes(c), centros: centros(c.mar, c.suelo) });
