/**
 * Catálogo de paletas disponibles en el navegador: las de Nubento, las aptas para daltonismo y las propias del usuario (guardadas solo en este navegador, como texto .pal).
 */
import { ACCESSIBLE, NUBENTO_PALETTES, parsePal, type Family, type Palette } from './paletas.ts';

const KEY = 'nb.paletas';

interface Stored {
  id: string;
  name: string;
  family: Family;
  text: string;
}

function readStored(): Stored[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((s) => s && typeof s.text === 'string' && typeof s.id === 'string' && (s.family === 'rr' || s.family === 'acc')) : [];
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
      /* una paleta guardada rota (o de otra variable) no debe romper el mapa */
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

/** Todas las paletas de una familia, agrupadas para el menú. */
export function palettesFor(fam: Family): { group: string; items: Palette[] }[] {
  return [
    { group: 'Nubento', items: NUBENTO_PALETTES.filter((x) => x.family === fam) },
    { group: 'Daltonismo', items: ACCESSIBLE.filter((x) => x.family === fam) },
    { group: 'Mis paletas', items: customPalettes().filter((x) => x.family === fam) },
  ].filter((g) => g.items.length);
}

/** La paleta elegida; si ya no existe (p. ej. se borró), la de Nubento. */
export function selectedPalette(fam: Family, id: string | undefined): Palette {
  const all = palettesFor(fam).flatMap((g) => g.items);
  return all.find((x) => x.id === id) ?? all[0];
}
