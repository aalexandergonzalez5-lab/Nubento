/**
 * Pantallas de paletas dentro de las opciones del mapa: selector, importar un .pal y editor para crear o
 * modificar una paleta propia. Solo arma HTML y borradores; el controlador maneja los eventos.
 */
import type { Producto } from './productos.ts';
import { esc } from '../ui/panel.ts';
import { colorAt, familyOf, hexRgb, rgbHex, type Family, type Palette, type RGBA, type Stop } from './paletas.ts';
import { palettesFor } from './paletas-store.ts';

export const FAMILY_NAME: Record<Family, string> = { rr: 'lluvia', acc: 'lluvia acumulada' };

/** Degradé CSS de una paleta entre lo y hi (unidades del dato). Lo transparente se ve como el fondo. */
export function paletteGradient(p: Palette, lo: number, hi: number, steps = 48): string {
  const parts: string[] = [];
  // Escala logarítmica: lo débil ocupa tanto lugar como lo fuerte.
  for (let i = 0; i <= steps; i++) {
    const v = lo * Math.pow(hi / lo, i / steps);
    const c = colorAt(p.stops, v * p.scale);
    const css = c ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})` : 'transparent';
    parts.push(`${css} ${((i / steps) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg,${parts.join(',')})`;
}

export function paletteSection(p: Producto, current: Palette): string {
  const groups = palettesFor(familyOf(p.id))
    .map(
      (g) =>
        `<optgroup label="${esc(g.group)}">${g.items
          .map((x) => `<option value="${esc(x.id)}" ${x.id === current.id ? 'selected' : ''}>${esc(x.name)}</option>`)
          .join('')}</optgroup>`,
    )
    .join('');
  const [lo, hi] = p.range;
  return `
    <div class="opt col"><strong>Paleta de colores <span class="muted">(${FAMILY_NAME[current.family]})</span></strong>
      <select name="palette" class="select" aria-label="Paleta de colores">${groups}</select>
      <div class="pal-prev" style="background:${paletteGradient(current, lo, hi)}" aria-hidden="true"></div>
      <span class="muted small">${esc(current.source || '')}</span>
      <div class="pal-actions">
        <button type="button" class="chipbtn" data-pal="import">Importar .pal</button>
        <button type="button" class="chipbtn" data-pal="new">Crear</button>
        ${current.custom ? '<button type="button" class="chipbtn" data-pal="edit">Editar</button>' : ''}
        <button type="button" class="chipbtn" data-pal="export">Exportar</button>
        ${current.custom ? '<button type="button" class="chipbtn danger" data-pal="delete">Borrar</button>' : ''}
      </div>
    </div>`;
}

export function importView(p: Producto, error: string | null): string {
  return `
    <div class="sheet" role="document">
      <div class="sheet-head"><h2>Importar paleta</h2><button type="button" class="link" data-pal="back">Volver</button></div>
      <p class="small">Archivos <strong>.pal</strong> (formato de GR2Analyst) de lluvia, en mm/h (<code>Product: RR</code>),
      o de lluvia acumulada, en mm (<code>Product: ACC</code>). Si el archivo no dice para qué es, se usa para ${FAMILY_NAME[familyOf(p.id)]}.
      Queda guardada solo en este navegador.</p>
      <label class="opt col"><strong>Archivo</strong><input type="file" accept=".pal,.txt,text/plain" data-pal="file"></label>
      <label class="opt col"><strong>Nombre</strong><input type="text" name="palname" class="input" maxlength="40" placeholder="Mi paleta"></label>
      <label class="opt col"><strong>O pegá el contenido</strong>
        <textarea name="paltext" class="input mono" rows="8" spellcheck="false" placeholder="Product: RR&#10;Units: MM/H&#10;Color: 0.1 164 164 255&#10;Color: 50 255 0 0"></textarea></label>
      ${error ? `<p class="palerr" role="alert">${esc(error)}</p>` : ''}
      <button type="button" class="primary" data-pal="save-import">Guardar y usar</button>
    </div>`;
}

export interface Draft {
  id?: string;
  name: string;
  family: Family;
  stops: Stop[];
}

/** Borrador editable a partir de una paleta: valores en unidades del dato y, si son muchos, resumidos. */
export function draftFrom(p: Palette, range: [number, number], asCopy: boolean): Draft {
  // c2 (fin de tramo con otro color) no se edita: se descarta y el degradé va al color siguiente.
  let stops = p.stops.map(({ c2: _c2, ...s }) => ({ ...s, v: +(s.v / p.scale).toFixed(2) }));
  if (stops.length > 16) {
    // Paletas de muchos colores: 11 puntos repartidos en la escala alcanzan para editar.
    const [lo, hi] = range;
    stops = Array.from({ length: 11 }, (_, i) => {
      const v = +(lo * Math.pow(hi / lo, i / 10)).toFixed(1);
      return { v, c: (colorAt(p.stops, v * p.scale) ?? [0, 0, 0, 0]) as RGBA };
    }).filter((s) => s.c[3] > 0);
  }
  return { id: asCopy ? undefined : p.id, name: asCopy ? `${p.name} (copia)` : p.name, family: p.family, stops };
}

export function editorView(d: Draft, range: [number, number], unit: string, error: string | null): string {
  const rows = d.stops
    .map(
      (s, i) => `
      <div class="pal-row" data-i="${i}">
        <input type="number" step="any" class="input num" data-pe="v" value="${s.v}" aria-label="Valor ${i + 1} (${esc(unit)})">
        <input type="color" data-pe="c" value="${rgbHex(s.c)}" aria-label="Color ${i + 1}">
        <label class="small"><input type="checkbox" data-pe="solid" ${s.solid ? 'checked' : ''}> fijo</label>
        ${s.c[3] < 255 ? '<span class="muted small" title="Este color tiene transparencia">transp.</span>' : ''}
        <button type="button" class="link" data-pe="del" aria-label="Quitar color ${i + 1}">✕</button>
      </div>`,
    )
    .join('');
  return `
    <div class="sheet" role="document">
      <div class="sheet-head"><h2>${d.id ? 'Editar' : 'Crear'} paleta</h2><button type="button" class="link" data-pal="back">Cancelar</button></div>
      <label class="opt col"><strong>Nombre</strong><input type="text" name="palname" class="input" maxlength="40" value="${esc(d.name)}"></label>
      <div class="pal-prev big" style="background:${draftGradient(d, range)}" aria-hidden="true"></div>
      <p class="small muted">Valores en ${esc(unit)} (${FAMILY_NAME[d.family]}). Entre un valor y el siguiente el color pasa en
      degradé; con "fijo" queda igual hasta el siguiente. Por debajo del primer valor no se pinta.</p>
      <div class="pal-rows">${rows}</div>
      <button type="button" class="chipbtn" data-pe="add">+ Agregar color</button>
      ${error ? `<p class="palerr" role="alert">${esc(error)}</p>` : ''}
      <button type="button" class="primary" data-pal="save-edit">Guardar y usar</button>
    </div>`;
}

export function draftPalette(d: Draft): Palette {
  return { id: d.id ?? 'borrador', name: d.name, family: d.family, source: 'Paleta propia', scale: 1, units: '', stops: [...d.stops].sort((a, b) => a.v - b.v) };
}

export const draftGradient = (d: Draft, range: [number, number]) => paletteGradient(draftPalette(d), range[0], range[1]);

export const setStopColor = (s: Stop, hex: string) => {
  s.c = [...hexRgb(hex), s.c[3] || 255] as RGBA;
};
