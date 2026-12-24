/**
 * El cielo de un lugar visto por el satélite, para el dibujo de Inicio: cuánto está cubierto, con qué nubes, qué hay alrededor y qué
 * nubes vienen. Altura y espesor de NOAA (providers/goes/nubes.ts), con el movimiento medido entre imágenes. docs/inicio.md.
 */
import type { CieloSat, ParteCielo } from '../shared/inicio.ts';
import { tauDe, tipoNube, type NubeId } from '../shared/nubes.ts';
import { NUBES_GRID as G } from './providers/goes/abi.ts';
import type { CampoNubes } from './providers/goes/nubes.ts';

const KM = 111.32, RAD = Math.PI / 180;
/** Lo que se tiene encima: hasta acá (km). */
const ENCIMA = 20;
const ANILLOS: [number, number][] = [[20, 45], [45, 100]];
/** Cuánto cuenta una nube finita (espesor < 3,6), y una que se ve por su altura pero sin espesor medido: desde abajo casi no se notan. */
const FINA = 0.7, APENAS = 0.4;
const VIEJO = 40 * 60_000;

interface Celda { d: number; az: number; tipo: NubeId | null; alto: number; peso: number; tapa: number }

function celdas(c: CampoNubes, ns: { lon: number; lat: number; r?: number }[], lon: number, lat: number, km: number): Celda[] {
  const kx = KM * Math.cos(lat * RAD), out: Celda[] = [];
  const cerca = ns.filter((n) => Math.hypot((n.lon - lon) * kx, (n.lat - lat) * KM) < km + 120);
  const i0 = Math.max(0, Math.floor((lon - km / kx - G.w) / G.step)), i1 = Math.min(G.W - 1, Math.floor((lon + km / kx - G.w) / G.step));
  const j0 = Math.max(0, Math.floor((G.n - lat - km / KM) / G.step)), j1 = Math.min(G.H - 1, Math.floor((G.n - lat + km / KM) / G.step));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = G.w + (i + 0.5) * G.step, y = G.n - (j + 0.5) * G.step, dx = (x - lon) * kx, dy = (y - lat) * KM, d = Math.hypot(dx, dy);
    if (d > km) continue;
    const k = j * G.W + i, alto = c.alto[k] / 10, tau = tauDe(c.tau[k]), hay = alto > 0 || tau > 0;
    let r = Infinity;
    if (hay) for (const n of cerca) r = Math.min(r, Math.hypot((n.lon - x) * kx, (n.lat - y) * KM) / Math.max(8, n.r ?? 8));
    out.push({ d, az: (Math.atan2(dx, dy) / RAD + 360) % 360, tipo: hay ? tipoNube(alto, tau, r) : null, alto, peso: tau >= 3.6 ? 1 : tau > 0 ? FINA : hay ? APENAS : 0, tapa: hay ? 1 - Math.exp(-tau / 8) : 0 });
  }
  return out;
}

function resumir(xs: Celda[]): { cubierto: number; tapa: number; tipo: NubeId | null; alto: number } {
  const con = xs.filter((x) => x.tipo), cuenta = new Map<NubeId, number>();
  for (const x of con) cuenta.set(x.tipo!, (cuenta.get(x.tipo!) ?? 0) + 1);
  const tipo = [...cuenta].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, suyas = con.filter((x) => x.tipo === tipo);
  const r = (v: number) => Math.round(v * 100) / 100;
  return { cubierto: r(xs.reduce((s, x) => s + x.peso, 0) / (xs.length || 1)), tapa: r(xs.reduce((s, x) => s + x.tapa, 0) / (xs.length || 1)), tipo, alto: Math.round((suyas.reduce((s, x) => s + x.alto, 0) / (suyas.length || 1)) * 10) / 10 };
}

/** `v`: hacia dónde se mueven las nubes ahí (grados por minuto). `mmh`: lluvia estimada en el lugar. */
export function cieloDe(c: CampoNubes | null, ns: { lon: number; lat: number; r?: number }[], lon: number, lat: number, v: [number, number] | null, mmh: number | null, now: number): CieloSat | null {
  if (!c || now - c.t > VIEJO || lon < G.w + 1 || lat > G.n - 1 || lon > G.w + G.W * G.step - 1 || lat < G.n - G.H * G.step + 1) return null;
  const xs = celdas(c, ns, lon, lat, ANILLOS.at(-1)![1]), aca = resumir(xs.filter((x) => x.d <= ENCIMA)), partes: ParteCielo[] = [];
  for (let az = 0; az < 360; az += 45)
    for (const [a, b] of ANILLOS) {
      const p = resumir(xs.filter((x) => x.d > a && x.d <= b && Math.abs(((x.az - az + 540) % 360) - 180) <= 22.5));
      if (p.tipo && p.cubierto >= 0.15) partes.push({ az, km: Math.round((a + b) / 2), tipo: p.tipo, cubierto: p.cubierto, alto: p.alto });
    }
  let luego: CieloSat['luego'] = null;
  const kmh = v ? Math.hypot(v[0] * KM * Math.cos(lat * RAD), v[1] * KM) * 60 : 0;
  const hacia = v ? Math.round((Math.atan2(v[0] * Math.cos(lat * RAD), v[1]) / RAD + 360) % 360) : 0;
  if (v && kmh >= 10 && kmh <= 160) {
    // Lo que ahora está a una hora de acá, por donde vienen.
    const p = resumir(celdas(c, ns, lon - v[0] * 60, lat - v[1] * 60, ENCIMA));
    luego = { cubierto: p.cubierto, tipo: p.tipo, de: (hacia + 180) % 360 };
  }
  return { hora: new Date(c.t).toISOString(), cubierto: aca.cubierto, tapa: aca.tapa, tipo: aca.tipo, partes, mov: kmh >= 5 && kmh <= 160 ? { kmh: Math.round(kmh), hacia } : null, luego, llueve: aca.cubierto > 0.5 && (mmh ?? 0) >= 0.5 };
}
