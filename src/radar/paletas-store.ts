/**
 * Catálogo de paletas disponibles en el navegador: la oficial de WebMet (viene del servidor), las incluidas,
 * las aptas para daltonismo y las propias del usuario (guardadas solo en este navegador, como texto .pal).
 */
import type { RadarProduct } from '../../shared/radar.ts';
import { ACCESSIBLE, NUBENTO_PALETTES, familyOf, fromColors, parsePal, type Family, type Palette } from './paletas.ts';
import { INCLUDED } from './paletas-incluidas.ts';

const KEY = 'nb.paletas';
export const OFFICIAL_ID = 'webmet';

interface Stored {
  id: string;
  name: string;
  family: Family;
  text: string;
}

function readStored(): Stored[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((s) => s && typeof s.text === 'string' && typeof s.id === 'string') : [];
  } catch {
    return [];
  }
}

export function customPalettes(): Palette[] {
  const out: Palette[] = [];
  for (const s of readStored()) {
    try {
      out.push({ ...parsePal(s.text, { id: s.id, name: s.name, family: s.family, source: 'Paleta propia' }), name: s.name, custom: true });
    } catch {
      /* una paleta guardada rota no debe romper el radar */
    }
  }
  return out;
}

/** Guarda (o reemplaza, si el id existe) una paleta propia. Devuelve su id. */
export function saveCustom(p: { id?: string; name: string; family: Family; text: string }): string {
  const list = readStored();
  const id = p.id ?? `propia-${Date.now().toString(36)}`;
  const item: Stored = { id, name: p.name.trim() || 'Mi paleta', family: p.family, text: p.text };
  const i = list.findIndex((s) => s.id === id);
  if (i >= 0) list[i] = item;
  else list.push(item);
  localStorage.setItem(KEY, JSON.stringify(list));
  return id;
}

export function deleteCustom(id: string) {
  localStorage.setItem(KEY, JSON.stringify(readStored().filter((s) => s.id !== id)));
}

/** La paleta oficial de WebMet de un producto (la que viene en /api/radar). */
export function officialPalette(p: RadarProduct): Palette | null {
  // Un producto calculado por Nubento no tiene paleta de WebMet (la de su fuente está en otra unidad).
  if (!p.legend || p.derived) return null;
  return fromColors(
    { id: OFFICIAL_ID, name: 'WebMet (oficial)', family: familyOf(p.id), source: `WebMet · OHMC (${p.legend.colormap})` },
    p.legend.colors,
    p.legend.vmin,
    p.legend.vmax,
    p.unit,
  );
}

/** Todas las paletas para la familia del producto, agrupadas para el menú. */
export function palettesFor(p: RadarProduct): { group: string; items: Palette[] }[] {
  const fam = familyOf(p.id);
  const official = officialPalette(p);
  return [
    { group: 'WebMet', items: official ? [official] : [] },
    { group: 'Nubento', items: NUBENTO_PALETTES.filter((x) => x.family === fam) },
    { group: 'Incluidas', items: INCLUDED.filter((x) => x.family === fam) },
    { group: 'Daltonismo', items: ACCESSIBLE.filter((x) => x.family === fam) },
    { group: 'Mis paletas', items: customPalettes().filter((x) => x.family === fam) },
  ].filter((g) => g.items.length);
}

/** La paleta elegida para el producto; si ya no existe (p. ej. se borró), la oficial. */
export function selectedPalette(p: RadarProduct, id: string | undefined): Palette | null {
  const all = palettesFor(p).flatMap((g) => g.items);
  return all.find((x) => x.id === id) ?? all.find((x) => x.id === OFFICIAL_ID) ?? all[0] ?? null;
}
