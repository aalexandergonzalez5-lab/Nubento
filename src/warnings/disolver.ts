/**
 * Relleno de las alertas por nivel, sin superposiciones (lógica pura: la usan layers.ts y su worker).
 * Cada nivel es la unión de sus zonas menos lo que ya cubre un nivel más alto: en un lugar se ve el nivel más alto y
 * cada nivel tiene siempre el mismo tono (antes, donde se pisaban dos alertas naranjas los rellenos transparentes se
 * sumaban y parecía rojo). Librería: polygon-clipping (MIT).
 */
import polygonClipping, { type MultiPolygon as PcMulti, type Polygon as PcPoly } from 'polygon-clipping';
import type { WarningFeature } from '../../shared/warnings.ts';

export interface LevelFill {
  type: 'Feature';
  properties: { level: string };
  geometry: { type: 'MultiPolygon'; coordinates: PcMulti };
}

export interface FillInput {
  level: string;
  geometry: WarningFeature['geometry'];
}

const toPc = (g: WarningFeature['geometry']): PcMulti | null => {
  if (!g) return null;
  if (g.type === 'Polygon') return [g.coordinates as unknown as PcPoly];
  if (g.type === 'MultiPolygon') return g.coordinates as unknown as PcMulti;
  return null;
};

/** Si la geometría del SMN rompe la librería, se usa cada polígono tal cual (vuelven las superposiciones, no se pierde nada). */
export function dissolveByLevel(features: (FillInput | WarningFeature)[]): LevelFill[] {
  const levelOf = (f: FillInput | WarningFeature) => ('properties' in f ? f.properties.level : f.level);
  const out: LevelFill[] = [];
  let above: PcMulti = [];
  for (const level of ['rojo', 'naranja', 'amarillo', 'desconocido']) {
    const polys = features.filter((f) => levelOf(f) === level).map((f) => toPc(f.geometry)).filter((g): g is PcMulti => !!g);
    if (!polys.length) continue;
    try {
      const u = polygonClipping.union(polys[0], ...polys.slice(1));
      const shown = above.length ? polygonClipping.difference(u, above) : u;
      if (shown.length) out.push({ type: 'Feature', properties: { level }, geometry: { type: 'MultiPolygon', coordinates: shown } });
      above = above.length ? polygonClipping.union(above, u) : u;
    } catch {
      for (const g of polys) out.push({ type: 'Feature', properties: { level }, geometry: { type: 'MultiPolygon', coordinates: g } });
    }
  }
  return out;
}
