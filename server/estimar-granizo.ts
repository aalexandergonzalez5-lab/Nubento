/**
 * Granizo estimado por tormenta, con lo que hay: núcleo y tope del OHMC (volumen completo) + isotermas del GFS.
 *
 * El radar no da la reflectividad a cada altura (WebMet publica solo el ángulo más bajo), así que se arma un
 * perfil vertical aproximado de dos puntos: el núcleo (dBZ máximo) a la altura del haz más bajo, y el tope del
 * OHMC (última altura con eco y su dBZ), con una recta entre los dos. Una tormenta real suele mantener la
 * reflectividad alta hasta más arriba, así que esto tiende a QUEDARSE CORTO (subestima), no a exagerar.
 *
 *   - POH (probabilidad de granizo): Waldvogel et al. (1979), con la fórmula de Foote et al. (2005) / Delobbe y
 *     Holleman (2006) que usa MeteoSuiza: POH = 0,319 + 0,133·ΔH, ΔH = altura de 45 dBZ − isoterma de 0 °C (km).
 *   - MESH (tamaño máximo esperado): Witt et al. (1998), MESH = 2,54·SHI^0,5 (mm), integrando el perfil.
 *   - Densidad de VIL: VIL / altura del tope (Amburn y Wolf 1997): ≥ 3,5 g/m³ suele acompañar granizo grande.
 */

import type { RadarSite, StormCoresRecord } from '../shared/radar.ts';
import { isoAt, type IsoGrid } from './providers/gfs/index.ts';

export interface HailInput {
  /** dBZ del núcleo y altura (m s.n.m.) del haz más bajo donde se midió. */
  zLow: number;
  hLow: number;
  /** dBZ en el tope y su altura (m s.n.m.). */
  zTop: number;
  hTop: number;
  /** Isotermas de 0 °C y −20 °C y altura del terreno (m s.n.m.). */
  h0: number;
  hm20: number;
  ground: number;
}

export interface HailEstimate {
  /** Altura estimada de los 45 dBZ (m s.n.m.); null si el núcleo no llega a 45 dBZ. */
  h45: number | null;
  /** 0 a 1. */
  poh: number;
  /** mm (0 si no hay reflectividad ≥ 40 dBZ sobre la isoterma de 0 °C). */
  mesh: number;
  /** kg/m² y g/m³. */
  vil: number;
  vilDensity: number;
}

/** Elevación más baja de los RMA (estrategias 0315 y 1000): 0,5°. */
export const LOWEST_ELEV_DEG = 0.5;
const KE = (4 / 3) * 6_371_000;

/** Altura del centro del haz (m sobre el radar) a `km` de distancia, con refracción normal (tierra de 4/3). */
export function beamHeight(km: number, elevDeg = LOWEST_ELEV_DEG): number {
  const r = km * 1000;
  const e = (elevDeg * Math.PI) / 180;
  return Math.sqrt(r * r + KE * KE + 2 * r * KE * Math.sin(e)) - KE;
}

export function distanceKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

export function estimateHail(x: HailInput): HailEstimate {
  const hLow = Math.min(x.hLow, x.hTop);
  const hTop = x.hTop;
  const zHi = Math.max(x.zLow, x.zTop);
  const zTop = Math.min(x.zTop, zHi);
  const zAt = (h: number) => (h <= hLow || hTop <= hLow ? zHi : zHi + ((zTop - zHi) * (h - hLow)) / (hTop - hLow));

  let h45: number | null = null;
  if (zHi >= 45) h45 = zTop >= 45 ? hTop : hLow + ((45 - zHi) / (zTop - zHi)) * (hTop - hLow);
  const poh = h45 === null ? 0 : Math.min(1, Math.max(0, 0.319 + 0.133 * ((h45 - x.h0) / 1000)));

  // Integración vertical cada 50 m, del haz más bajo al tope.
  const dh = 50;
  let shi = 0;
  let vil = 0;
  for (let h = hLow + dh / 2; h < hTop; h += dh) {
    const z = zAt(h);
    const wz = z <= 40 ? 0 : z >= 50 ? 1 : (z - 40) / 10;
    if (wz > 0 && h > x.h0) {
      const wt = h >= x.hm20 ? 1 : (h - x.h0) / Math.max(1, x.hm20 - x.h0);
      shi += 5e-6 * 10 ** (0.084 * z) * wz * wt * dh;
    }
    vil += 3.44e-6 * (10 ** (Math.min(z, 56) / 10)) ** (4 / 7) * dh;
  }
  shi *= 0.1;
  const mesh = shi > 0 ? 2.54 * Math.sqrt(shi) : 0;
  const depth = Math.max(1, hTop - x.ground);
  return { h45, poh, mesh, vil, vilDensity: (vil / depth) * 1000 };
}

/**
 * Agrega la estimación de granizo a cada núcleo con tope. El tope del OHMC está en metros sobre el radar: se le
 * suma la altura del terreno del GFS en el radar (aproximada, ±100 m) para pasarlo a metros s.n.m.
 */
export function addHail(records: StormCoresRecord[], sites: Pick<RadarSite, 'code' | 'lat' | 'lon'>[], grid: IsoGrid): void {
  for (const rec of records) {
    const site = sites.find((s) => s.code === rec.radar);
    if (!site) continue;
    const base = isoAt(grid, site.lon, site.lat)?.ground ?? 0;
    for (const c of rec.cores) {
      if (c.topM === null || c.topDbz === null) continue;
      const iso = isoAt(grid, c.lon, c.lat);
      if (!iso || iso.hm20 === null) continue;
      const hTop = base + c.topM;
      const hLow = base + beamHeight(distanceKm(site.lon, site.lat, c.lon, c.lat));
      const e = estimateHail({ zLow: c.maxDbz ?? c.dbz, hLow, zTop: c.topDbz, hTop, h0: iso.h0, hm20: iso.hm20, ground: iso.ground });
      c.hail = {
        poh: Math.round(e.poh * 100) / 100,
        mesh: Math.round(e.mesh * 10) / 10,
        vild: Math.round(e.vilDensity * 100) / 100,
        h45: e.h45 === null ? null : Math.round(e.h45),
        h0: Math.round(iso.h0),
        hm20: Math.round(iso.hm20),
        top: Math.round(hTop),
      };
    }
  }
}
