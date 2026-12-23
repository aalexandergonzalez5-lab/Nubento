/** Los avisos de las últimas 24 h: cuáles estaban publicados a cada hora, para que la animación los muestre como fueron. */
import type { WarningFeature } from './warnings.ts';

export interface AvisoCerrado {
  f: WarningFeature;
  /** Desde cuándo y hasta cuándo estuvo en pie (ms): emitido, y vencido, reemplazado o retirado. */
  desde: number;
  hasta: number;
}
export interface AvisosHistoria {
  /** Desde cuándo Nubento viene anotando (ms). De antes puede faltar alguno. */
  desde: number;
  cerrados: AvisoCerrado[];
  /** De los que siguen en pie, los que ya estaban antes de su última emisión (id → ms). */
  vivos: Record<string, number>;
}

/** Los avisos publicados en el momento t. `vivos`: los de ahora. Todavía hay que ver si a esa hora ya regían (activeAt). */
export function avisosA(t: number, vivos: WarningFeature[], h: AvisosHistoria | null): WarningFeature[] {
  const ids = new Set(vivos.map((f) => f.properties.id));
  return [
    // Un ACP no trae hora de inicio: antes de su emisión no existía.
    ...vivos.filter((f) => !((h?.vivos[f.properties.id] ?? Date.parse(f.properties.sent)) > t)),
    ...(h?.cerrados ?? []).filter((c) => c.desde <= t && t < c.hasta && !ids.has(c.f.properties.id)).map((c) => c.f),
  ];
}
