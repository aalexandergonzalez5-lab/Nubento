/** Qué puede traer cada tormenta (shared/peligros.ts), el ambiente del día pintado y por dónde pasaron los topes. */
import { consensusDay } from '../shared/modelos.ts';
import { alturaTope, AMBIENTE, PEL_COLORS, peligrosDe, type Peligros, type TrazaResponse } from '../shared/peligros.ts';
import type { SatStorm } from '../shared/tormentas-sat.ts';
import { evidenciaDe, type Contexto } from './evidencia.ts';
import { encodePngIndexed } from './png.ts';
import { nivelesAt, type IsoGrid } from './providers/gfs/index.ts';
import type { SatTops } from './providers/goes/topes.ts';
import type { ModelStore } from './providers/modelos/index.ts';
import { BOX, NI, NJ, STEP } from './providers/modelos/region.ts';

export type AmbienteId = keyof typeof AMBIENTE;
export const esAmbiente = (x: string): x is AmbienteId => x in AMBIENTE;
/** Ancho de la imagen del ambiente: 3 píxeles por casilla de 0,25°. */
const W = (NI - 1) * 3;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const H = Math.round((W * (mercY(BOX.north) - mercY(BOX.south))) / (((BOX.east - BOX.west) * Math.PI) / 180));

/** Paleta: el índice es la posición entre nada (0), baja (1), media (2) y alta (3), en 254 pasos. */
const PAL = (() => {
  const rgb = PEL_COLORS.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const p = new Uint8Array(256 * 4);
  for (let i = 1; i < 256; i++) {
    const t = ((i - 1) / 254) * 3, a = Math.max(1, Math.min(2, Math.floor(t))), f = Math.max(0, t - a);
    for (let c = 0; c < 3; c++) p[i * 4 + c] = Math.round(rgb[a][c] + (rgb[a + 1][c] - rgb[a][c]) * f);
    p[i * 4 + 3] = t < 0.85 ? 0 : t < 1 ? Math.round(((t - 0.85) / 0.15) * 90) : Math.round(90 + ((t - 1) / 2) * 50);
  }
  return p;
})();

/** Imagen del ambiente en proyección del mapa (Mercator), interpolada entre casillas. */
export function pintarAmbiente(v: Float32Array, q: AmbienteId): Buffer {
  const [a, b, c] = AMBIENTE[q].pasos;
  const pos = (x: number) => (x < a ? x / a : x < b ? 1 + (x - a) / (b - a) : x < c ? 2 + (x - b) / (c - b) : 3);
  const at = (k: number) => (Number.isFinite(v[k]) ? Math.max(0, v[k]) : 0);
  const out = new Uint8Array(W * H), y0 = mercY(BOX.north), y1 = mercY(BOX.south);
  for (let py = 0; py < H; py++) {
    const lat = (Math.atan(Math.sinh(y0 + ((y1 - y0) * (py + 0.5)) / H)) * 180) / Math.PI;
    const y = Math.max(0, Math.min(NJ - 1.001, (BOX.north - lat) / STEP)), j = Math.floor(y), fy = y - j;
    for (let px = 0; px < W; px++) {
      const x = Math.min(NI - 1.001, (px + 0.5) / 3), i = Math.floor(x), fx = x - i, k = j * NI + i;
      const z = (at(k) * (1 - fx) + at(k + 1) * fx) * (1 - fy) + (at(k + NI) * (1 - fx) + at(k + NI + 1) * fx) * fy;
      out[py * W + px] = 1 + Math.round((pos(z) / 3) * 254);
    }
  }
  return encodePngIndexed(W, H, out, PAL);
}

export interface PeligrosDeps {
  modelos: () => ModelStore | null;
  gfs: () => IsoGrid | null;
  topes: SatTops;
  cuadros: () => { id: string; time: string }[];
  /** Estaciones, avisos, globos y frentes de este momento. */
  contexto?: () => Contexto;
}

export function crearPeligros(d: PeligrosDeps) {
  const png = new Map<AmbienteId, { v: string; body: Buffer }>();
  return {
    /** `t`: hora de lo que se ve; `r`: radio de la zona activa, si es una celda. */
    de(s: SatStorm, topK: number, t = Date.now(), r?: number): Peligros {
      const dias = d.modelos()?.point(s.lon, s.lat, Date.now(), 1).models.flatMap((m) => m.days) ?? [];
      const g = d.gfs(), n = g ? nivelesAt(g, s.lon, s.lat) : null;
      const dia = dias.length ? consensusDay(dias) : null, c = d.contexto?.();
      return peligrosDe(s, dia, n && alturaTope(topK, n.hTrop, n.tTrop, n.h20), c ? evidenciaDe(c, s, dia, t, r) : null);
    },
    /** Cortante 0–6 km (m/s) y viento en 250 hPa donde está la tormenta. */
    vientoEn(lon: number, lat: number): { shear: number | null; alto: { u: number; v: number } | null } {
      const dias = d.modelos()?.point(lon, lat, Date.now(), 1).models.flatMap((m) => m.days) ?? [], g = d.gfs();
      const i = g ? Math.round((lon - g.west) / g.step) : -1, j = g ? Math.round((g.north - lat) / g.step) : -1;
      const k = g && i >= 0 && j >= 0 && i < g.ni && j < g.nj ? j * g.ni + i : -1, u = k < 0 ? NaN : g!.u250[k], v = k < 0 ? NaN : g!.v250[k];
      return { shear: dias.length ? consensusDay(dias).shear : null, alto: Number.isFinite(u) && Number.isFinite(v) ? { u, v } : null };
    },
    ambiente(q: AmbienteId): { v: string; body: Buffer } | null {
      const m = d.modelos();
      if (!m) return null;
      const v = m.version(), hit = png.get(q);
      if (hit?.v === v) return hit;
      const f = m.ambiente(q);
      if (!f) return null;
      const r = { v, body: pintarAmbiente(f, q) };
      png.set(q, r);
      return r;
    },
    /** Topes que sobresalen de las 2 h anteriores a una imagen. */
    traza(id: string | null): TrazaResponse {
      const fs = d.cuadros(), i = id ? fs.findIndex((f) => f.id === id) : fs.length - 1;
      if (i < 0) return { frame: null, topes: [] };
      const t = Date.parse(fs[i].time);
      return {
        frame: fs[i].id,
        topes: fs.slice(Math.max(0, i - 12), i).flatMap((f) => {
          const min = Math.round((t - Date.parse(f.time)) / 60_000);
          return min > 125 ? [] : d.topes.get(f.id).tops.map((o) => ({ lon: Math.round(o.lon * 1000) / 1000, lat: Math.round(o.lat * 1000) / 1000, min }));
        }),
      };
    },
  };
}
