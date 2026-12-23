/**
 * Íconos del tiempo, dibujados acá para que sean los mismos en el mapa, en el panel y en el inicio.
 * Caja de 24×24. `s`: trazo; `f`: relleno; `h`: relleno con un borde del color del fondo, para despegarlo de lo de atrás.
 */
import type { Fenomeno } from './fenomeno.ts';

export type Icono = Fenomeno | 'granizo' | 'sol' | 'tornado' | 'potencial';
type Trazo = ['s' | 'f' | 'h', string];

const NUBE = 'M6.6 14.5h10.8a4.1 4.1 0 0 0 .5-8.2 6 6 0 0 0-11.4-.9 4.6 4.6 0 0 0 .1 9.1z';
export const ICONOS: Record<Icono, Trazo[]> = {
  tormenta: [['f', NUBE], ['h', 'M13.4 9 8.2 16.4h3.3L10 23l6.6-8.6h-3.5L15 9z']],
  lluvia: [['f', NUBE], ['s', 'M8 17.5l-1.2 3.6M12.6 17.5l-1.2 3.6M17.2 17.5 16 21.1']],
  granizo: [['f', NUBE], ['f', 'M7.4 16.8a1.9 1.9 0 1 0 .01 0zM12.2 19a1.9 1.9 0 1 0 .01 0zM17 16.8a1.9 1.9 0 1 0 .01 0z']],
  viento: [['s', 'M2.5 9h11.2a2.8 2.8 0 1 0-2.7-3.5M2.5 13h16a2.9 2.9 0 1 1-2.8 3.7M2.5 17h8a2.2 2.2 0 1 1-2.1 2.8']],
  temperatura: [['s', 'M9.2 13.4V5.3a2.8 2.8 0 0 1 5.6 0v8.1a4.9 4.9 0 1 1-5.6 0z'], ['f', 'M11 8h2v6.8a2.9 2.9 0 1 1-2 0z']],
  nieve: [['s', 'M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8M9.6 4.2 12 6.4l2.4-2.2M9.6 19.8l2.4-2.2 2.4 2.2']],
  otros: [['s', 'M12 4 2.8 19.5h18.4zM12 10v4.4M12 17v.1']],
  tornado: [['s', 'M3.5 4.5h17M5.5 9h12.5M8.5 13.5h8M11 18h4.500M13 21.500h.6']],
  potencial: [['s', 'M4.6 18.8a9.2 9.2 0 1 1 14.8 0M12 14.6l4.2-5.2']],
  sol: [['f', 'M12 7.2a4.8 4.8 0 1 0 .01 0z'], ['s', 'M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M19.2 4.8l-1.7 1.7M6.5 17.5l-1.7 1.7']],
};
/** Versión para verse chiquita: sin la nube, para que lluvia y granizo no se confundan. */
export const CHICOS: Partial<Record<Icono, Trazo[]>> = {
  lluvia: [['f', 'M12 2.5s7 7.6 7 12.2a7 7 0 0 1-14 0C5 10.1 12 2.5 12 2.500z']],
  granizo: [['f', 'M8 3.500a4 4 0 1 0 .01 0zM17 8.500a3.6 3.6 0 1 0 .01 0zM9.5 13.500a4 4 0 1 0 .01 0z']],
};
export const NOMBRE: Record<Icono, string> = { tormenta: 'Tormenta', lluvia: 'Lluvia', granizo: 'Granizo', viento: 'Viento', temperatura: 'Temperatura', nieve: 'Nieve', otros: 'Otro fenómeno', sol: 'Sin lluvia', potencial: 'Potencial', tornado: 'Tornado' };

export function iconoSvg(i: Icono, cls = '', chico = false): string {
  const p = ((chico && CHICOS[i]) || ICONOS[i]).map(([m, d]) => (m === 's' ? `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="${d}" fill="currentColor"${m === 'h' ? ' class="tt-h"' : ''}/>`)).join('');
  return `<svg class="tt tt-${i} ${cls}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
}

/** Qué más puede traer, según el texto del propio aviso. No agrega nada que el organismo no diga. */
const TRAE: [Icono, RegExp][] = [
  ['tormenta', /tormentas?\b(?! de (arena|polvo))|tempestade|trovoada/],
  ['lluvia', /lluvia|precipitac|chuva|chaparron|chubasco/],
  ['granizo', /granizo/],
  ['viento', /rafaga|rachas?\b|viento|vento/],
  ['nieve', /\bnieve|nevada|\bneve\b/],
];
export function trae(principal: Icono, event: string, description: string): Icono[] {
  const t = `${event}. ${description}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return TRAE.filter(([i, re]) => i !== principal && re.test(t)).map(([i]) => i);
}
