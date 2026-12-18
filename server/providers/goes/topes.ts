/**
 * Tormentas fuertes vistas por satélite: topes que sobresalen (shared/topes.ts, Bedka y otros 2010) en cada imagen
 * infrarroja del GOES-19, con la tropopausa del GFS y los rayos del GLM a menos de 10 km; junto a cada tope se busca
 * la U/V fría (zona cálida viento abajo, con el viento en 250 hPa del GFS). Anda en todo el recorte
 * del satélite, también donde no hay radar (Chile, Uruguay, Paraguay, sur de Brasil).
 *
 * Cuesta poco (se miran solo los píxeles ≤ 215 K) y se guarda por imagen y corrida del GFS.
 */
import { SAT_GRID } from '../../../shared/satelite.ts';
import { findColdUV, findOvershootingTops, OT_FLASH_KM, type ColdUV, type OtMark, type OtResponse, type OvershootingTop } from '../../../shared/topes.ts';
import { tropAt, wind250At, type IsoGrid } from '../gfs/index.ts';
import type { Flash } from '../glm/parse.ts';

/** Argentina se barre ~7,5 min después del inicio de la imagen. */
const SCAN_OFFSET_MS = 7.5 * 60_000;
/** Rayos que se comparan: los 10 min alrededor del barrido. */
const FLASH_HALF_MS = 5 * 60_000;

export interface TopsSat {
  irFrame(id: string): { time: number; ir: Uint8Array } | null;
  newest(): string | null;
}
export interface TopsLightning {
  flashesBetween(from: number, to: number): Flash[] | null;
}

export class SatTops {
  private cache = new Map<string, (OvershootingTop & { uv: ColdUV | null })[]>();
  private sat: TopsSat;
  private gfs: () => IsoGrid | null;
  private glm: TopsLightning;

  constructor(sat: TopsSat, gfs: () => IsoGrid | null, glm: TopsLightning) {
    this.sat = sat;
    this.gfs = gfs;
    this.glm = glm;
  }

  /** Topes de una imagen (la más nueva si no se dice). */
  get(id: string | null = null): OtResponse {
    const fid = id ?? this.sat.newest();
    const g = this.gfs();
    const base: OtResponse = { generatedAt: new Date().toISOString(), frame: fid, time: null, gfs: g ? { run: g.run, valid: g.valid } : null, flashesFrom: null, tops: [], reason: null };
    const f = fid ? this.sat.irFrame(fid) : null;
    if (!f) return { ...base, frame: null, reason: 'todavía no hay imagen del satélite' };
    const scan = f.time + SCAN_OFFSET_MS;
    base.time = new Date(scan).toISOString();
    if (!g) return { ...base, reason: 'falta la tropopausa del modelo (GFS)' };
    const key = `${fid}|${g.run}|${g.valid}`;
    let tops = this.cache.get(key);
    if (!tops) {
      tops = findOvershootingTops(f.ir, SAT_GRID, (lon, lat) => tropAt(g, lon, lat)).map((t) => ({ ...t, uv: findColdUV(t, f.ir, SAT_GRID, wind250At(g, t.lon, t.lat)) }));
      this.cache.set(key, tops);
      while (this.cache.size > 16) this.cache.delete(this.cache.keys().next().value!);
    }
    const flashes = this.glm.flashesBetween(scan - FLASH_HALF_MS, scan + FLASH_HALF_MS);
    return {
      ...base,
      flashesFrom: flashes ? new Date(scan - FLASH_HALF_MS).toISOString() : null,
      tops: tops.map((t): OtMark => ({ ...t, flashes: flashes ? countNear(flashes, t.lon, t.lat, OT_FLASH_KM) : null })),
    };
  }
}

/** Rayos a menos de `km` de un punto. */
export function countNear(flashes: Flash[], lon: number, lat: number, km: number): number {
  const cos = Math.cos((lat * Math.PI) / 180);
  const dLat = km / 111.32, dLon = dLat / cos;
  let n = 0;
  for (const x of flashes) {
    if (Math.abs(x.lat - lat) > dLat || Math.abs(x.lon - lon) > dLon) continue;
    if (Math.hypot((x.lon - lon) * 111.32 * cos, (x.lat - lat) * 111.32) <= km) n++;
  }
  return n;
}
