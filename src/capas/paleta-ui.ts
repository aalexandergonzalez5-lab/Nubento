/**
 * Pantallas de paletas dentro de las opciones del mapa: selector, importar un .pal y editor para crear o
 * modificar una paleta propia. Solo arma HTML y borradores; el controlador maneja los eventos.
 */
import { esc } from '../ui/panel.ts';
import { colorDe, enEscala, ESCALA, esSat, hexRgb, posEscala, rgbHex, type Family, type Palette, type RGBA, type Stop } from './paletas.ts';
import { palettesFor } from './paletas-store.ts';

/** Degradé CSS de una paleta en su escala. Lo transparente se ve como el fondo. */
export function paletteGradient(p: Palette, steps = 48): string {
  const e = ESCALA[p.family].range, parts: string[] = [];
  // Los colores fijos (sin degradé) necesitan su corte justo donde cambia.
  const ts = new Set(Array.from({ length: steps + 1 }, (_, i) => i / steps));
  for (const s of p.stops) if (s.solid) for (const d of [-0.0005, 0.0005]) {
    const t = posEscala(p.family, e, s.v / p.scale) + d;
    if (t > 0 && t < 1) ts.add(t);
  }
  for (const t of [...ts].sort((a, b) => a - b)) {
    const c = colorDe(p, enEscala(p.family, e, t));
    parts.push(`${c ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})` : 'transparent'} ${(t * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg,${parts.join(',')})`;
}

/** Muestras para elegir la paleta de un toque. */
export const muestras = (fam: Family, elegida: string) =>
  palettesFor(fam)
    .map((x) => `<button type="button" class="pm" data-paleta="${esc(x.id)}" data-fam="${fam}" aria-pressed="${x.id === elegida}"><i style="background-image:${paletteGradient(x, 24)}"></i><span>${esc(x.name)}</span></button>`)
    .join('');

export function paletteSection(current: Palette): string {
  const f = current.family;
  return `
    <div class="opt col" data-fam="${f}"><strong>Colores <span class="muted">(${ESCALA[f].nombre})</span></strong>
      <div class="pm-g" role="group" aria-label="Paleta de colores">${muestras(f, current.id)}</div>
      ${current.source && current.source !== 'Nubento' ? `<span class="muted small">${esc(current.source)}</span>` : ''}
      <div class="pal-actions">
        <button type="button" class="chipbtn" data-pal="new">Crear</button>
        <button type="button" class="chipbtn" data-pal="import">Importar .pal</button>
        ${current.custom ? '<button type="button" class="chipbtn" data-pal="edit">Editar</button>' : ''}
        <button type="button" class="chipbtn" data-pal="export">Exportar</button>
        ${current.custom ? '<button type="button" class="chipbtn danger" data-pal="delete">Borrar</button>' : ''}
      </div>
    </div>`;
}

export function importView(f: Family, error: string | null): string {
  return `
    <div class="sheet" role="document">
      <div class="sheet-head"><h2>Importar paleta</h2><button type="button" class="link" data-pal="back">Volver</button></div>
      <p class="small">Archivos <strong>.pal</strong> (formato de GR2Analyst) de lluvia en mm/h (<code>Product: RR</code>),
      lluvia acumulada en mm (<code>ACC</code>), temperatura de las nubes en °C (<code>IR</code>) o vapor de agua en °C (<code>WV</code>). Si el archivo no dice para qué es, se usa para ${ESCALA[f].nombre}.
      Queda guardada solo en este navegador.</p>
      <label class="opt col"><strong>Archivo</strong><input type="file" accept=".pal,.txt,text/plain" data-pal="file"></label>
      <label class="opt col"><strong>Nombre</strong><input type="text" name="palname" class="input" maxlength="40" placeholder="Mi paleta"></label>
      <label class="opt col"><strong>O pegá el contenido</strong>
        <textarea name="paltext" class="input mono" rows="8" spellcheck="false" placeholder="${esSat(f) ? `Product: ${f === 'ir' ? 'IR' : 'WV'}&#10;Units: C&#10;Color: -80 255 0 0&#10;Color: -30 164 164 255` : 'Product: RR&#10;Units: MM/H&#10;Color: 0.1 164 164 255&#10;Color: 50 255 0 0'}"></textarea></label>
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
export function draftFrom(p: Palette, asCopy: boolean): Draft {
  // c2 (fin de tramo con otro color) no se edita: se descarta y el degradé va al color siguiente.
  let stops = p.stops.map(({ c2: _c2, ...s }) => ({ ...s, v: +(s.v / p.scale).toFixed(2) }));
  if (stops.length > 18) {
    // Paletas de muchos colores: 11 puntos repartidos en la escala alcanzan para editar.
    stops = Array.from({ length: 11 }, (_, i) => {
      const v = +enEscala(p.family, ESCALA[p.family].range, i / 10).toFixed(1);
      return { v, c: (colorDe(p, v) ?? [0, 0, 0, 0]) as RGBA };
    }).filter((s) => s.c[3] > 0 || esSat(p.family)).sort((a, b) => a.v - b.v);
  }
  return { id: asCopy ? undefined : p.id, name: asCopy ? `${p.name} (copia)` : p.name, family: p.family, stops };
}

export function editorView(d: Draft, error: string | null): string {
  const { unit } = ESCALA[d.family];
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
      <div class="pal-prev big" style="background:${draftGradient(d)}" aria-hidden="true"></div>
      <p class="small muted">Valores en ${esc(unit)} (${ESCALA[d.family].nombre}). Entre un valor y el siguiente el color pasa en
      degradé; con "fijo" queda igual hasta el siguiente. ${esSat(d.family) ? 'Más frío que el primer valor queda con su color.' : 'Por debajo del primer valor no se pinta.'}</p>
      <div class="pal-rows">${rows}</div>
      <button type="button" class="chipbtn" data-pe="add">+ Agregar color</button>
      ${error ? `<p class="palerr" role="alert">${esc(error)}</p>` : ''}
      <button type="button" class="primary" data-pal="save-edit">Guardar y usar</button>
    </div>`;
}

export function draftPalette(d: Draft): Palette {
  return { id: d.id ?? 'borrador', name: d.name, family: d.family, source: 'Paleta propia', scale: 1, units: '', stops: [...d.stops].sort((a, b) => a.v - b.v) };
}

export const draftGradient = (d: Draft) => paletteGradient(draftPalette(d));

export const setStopColor = (s: Stop, hex: string) => {
  s.c = [...hexRgb(hex), s.c[3] || 255] as RGBA;
};
