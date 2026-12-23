/** Qué puede traer cada tormenta (shared/peligros.ts) y por dónde pasaron los topes. */
import { consensusDay } from '../shared/modelos.ts';
import { alturaTope, peligrosDe, type LluviaNucleo, type Peligros, type TrazaResponse } from '../shared/peligros.ts';
import { baseNube } from '../shared/tipo-tormenta.ts';
import type { SatStorm } from '../shared/tormentas-sat.ts';
import { baseMedida, evidenciaDe, type Contexto } from './evidencia.ts';
import { nivelesAt, type IsoGrid } from './providers/gfs/index.ts';
import type { SatTops } from './providers/goes/topes.ts';
import type { ModelStore } from './providers/modelos/index.ts';

export interface PeligrosDeps {
  modelos: () => ModelStore | null;
  gfs: () => IsoGrid | null;
  topes: SatTops;
  cuadros: () => { id: string; time: string }[];
  /** Lluvia que estima el satélite alrededor de un núcleo a esa hora (null: no hay). */
  lluvia?: (lon: number, lat: number, t: number) => LluviaNucleo | null;
  /** ¿Hace frío en el suelo ahí a esa hora? */
  frio?: (lon: number, lat: number, t: number) => boolean;
  /** Estaciones, avisos, globos y frentes de este momento. */
  contexto?: () => Contexto;
}

export function crearPeligros(d: PeligrosDeps) {
  return {
    /** `t`: hora de lo que se ve; `r`: radio de la zona activa, si es una celda. */
    de(s: SatStorm, topK: number, t = Date.now(), r?: number): Peligros {
      const dias = d.modelos()?.point(s.lon, s.lat, Date.now(), 1).models.flatMap((m) => m.days) ?? [];
      const g = d.gfs(), n = g ? nivelesAt(g, s.lon, s.lat) : null;
      const dia = dias.length ? consensusDay(dias) : null, c = d.contexto?.();
      return peligrosDe(s, dia, n && alturaTope(topK, n.hTrop, n.tTrop, n.h20), c ? evidenciaDe(c, s, dia, t, r) : null, {
        frio: d.frio?.(s.lon, s.lat, t),
        viento: d.modelos()?.viento(s.lon, s.lat, t), trop: n && Number.isFinite(n.hTrop) ? n.hTrop / 1000 : null,
        // De un sistema enorme entero no se sabe dónde llueve: cada núcleo lleva la suya.
        lluvia: s.big ? null : d.lluvia?.(s.lon, s.lat, t),
      });
    },
    /** Cortante 0–6 km (m/s), viento en 250 hPa y base de la nube (m sobre el suelo) donde está la tormenta. */
    vientoEn(lon: number, lat: number, t = Date.now()): { shear: number | null; alto: { u: number; v: number } | null; base: number | null } {
      const dias = d.modelos()?.point(lon, lat, Date.now(), 1).models.flatMap((m) => m.days) ?? [], g = d.gfs();
      const i = g ? Math.round((lon - g.west) / g.step) : -1, j = g ? Math.round((g.north - lat) / g.step) : -1;
      const k = g && i >= 0 && j >= 0 && i < g.ni && j < g.nj ? j * g.ni + i : -1, u = k < 0 ? NaN : g!.u250[k], v = k < 0 ? NaN : g!.v250[k];
      const s = d.modelos()?.superficie?.(lon, lat, t), c = d.contexto?.();
      return { shear: dias.length ? consensusDay(dias).shear : null, alto: Number.isFinite(u) && Number.isFinite(v) ? { u, v } : null, base: (c && baseMedida(c.estaciones, lon, lat, t)) ?? (s ? baseNube(s.temp, s.hum) : null) };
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
