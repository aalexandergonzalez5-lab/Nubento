/**
 * Piezas de la tarjeta del punto tocado: una cabecera con el valor principal, secciones con mosaicos de datos
 * (dato grande, etiqueta chica, «est.» si es estimado) y un detalle plegable con las fuentes y la letra chica.
 * Todo HTML sin datos del usuario: los textos que vienen de afuera se escapan antes de llegar acá.
 */
import { numero } from '../../shared/formato.ts';

export interface Tile {
  /** Etiqueta (arriba, chica). */
  k: string;
  /** Dato (HTML ya escapado). */
  v: string;
  /** Aclaración debajo (HTML ya escapado). */
  sub?: string;
  /** Estimado (calculado por Nubento o un modelo), no medido. */
  est?: boolean;
  /** Resaltado (algo que pide atención: granizo muy probable, salto de rayos…). */
  warn?: boolean;
  /** Ocupa las dos columnas. */
  wide?: boolean;
  /** Una probabilidad: van juntas y más anchas, con el título entero. */
  prob?: boolean;
}

export function tile(t: Tile): string {
  return `<div class="rc-t${t.warn ? ' warn' : ''}${t.wide ? ' wide' : ''}"><span class="rc-tk"><span>${t.k}</span>${t.est ? '<i>est.</i>' : ''}</span><span class="rc-tv">${t.v}</span>${t.sub ? `<span class="rc-ts">${t.sub}</span>` : ''}</div>`;
}

export function section(title: string, tiles: Tile[], aside = ''): string {
  if (!tiles.length) return '';
  return `<div class="rc-sec"><div class="rc-st"><span>${title}</span>${aside ? `<span class="rc-as">${aside}</span>` : ''}</div><div class="rc-grid">${tiles.map(tile).join('')}</div></div>`;
}

/**
 * La tarjeta entera. `kick`: producto y hora; `value`: el dato grande; `unit` y `word`: unidad y en
 * palabras; `sections`: lo que va debajo; `notes`: la letra chica (se pliega).
 */
export function card(o: { kick: string; value: string; unit?: string; word?: string; sub?: string; est?: boolean; sections: string[]; notes: string[]; open?: boolean }): string {
  const notes = o.notes.filter(Boolean);
  return `<div class="rcard">
    <div class="rc-kick">${o.kick}</div>
    <div class="rc-main"><span class="rc-vu"><span class="rc-v">${o.value}</span>${o.unit ? `<span class="rc-u">${o.unit}</span>` : ''}</span>${o.word ? `<span class="rc-w">${o.word}${o.est ? ' <i>est.</i>' : ''}</span>` : ''}</div>
    ${o.sub ? `<div class="rc-sub">${o.sub}</div>` : ''}
    ${o.sections.join('')}
    ${notes.length ? `<details class="rc-more"${o.open ? ' open' : ''}><summary>Detalle y fuentes</summary>${notes.map((n) => `<p>${n}</p>`).join('')}</details>` : ''}
  </div>`;
}

/** Número con coma decimal (es-AR). */
export const num = (v: number, dec = 0) => numero(v, dec, dec);
