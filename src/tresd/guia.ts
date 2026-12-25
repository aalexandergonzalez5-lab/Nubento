/** El mini tutorial de cada pantalla del 3D: sale la primera vez que se entra y se vuelve a ver con «?». */
import { trazo } from '../ui/salida.ts';

type Modo = 'camara' | 'cielo' | 'nubes';
const D = {
  uno: '<circle cx="12" cy="12" r="3"/><path d="M12 6V2.500M12 21.500V18M6 12H2.500M21.500 12H18"/>',
  dos: '<circle cx="8" cy="15" r="2.500"/><circle cx="16" cy="9" r="2.500"/><path d="M4.500 18.500L2.500 20.500M19.500 5.500L21.500 3.500"/>',
  palanca: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.500"/>',
  alto: '<path d="M7 20V5M3.500 8.500L7 5l3.500 3.500M17 4v15M13.500 15.500L17 19l3.500-3.500"/>',
  toque: '<rect x="3" y="4" width="18" height="9" rx="3"/><path d="M12 13v7M9.500 17.500L12 20l2.500-2.500"/>',
  mira: '<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400"/>',
  celu: '<rect x="7" y="3" width="10" height="18" rx="2.500"/><path d="M3 9v6M21 9v6"/>',
};
const pasos = (m: Modo, dedo: boolean): [string, string, string][] => m === 'nubes'
  ? [dedo ? [D.uno, 'Un dedo', 'Mirás para todos lados. Desde muy arriba, movés el mapa.'] : [D.uno, 'Arrastrar', 'Mirás para todos lados. Con el botón derecho te movés.'], dedo ? [D.dos, 'Dos dedos', 'Te acercás, te movés y girás.'] : [D.dos, 'Rueda', 'Te acerca y te aleja.'], [D.palanca, 'Palanca', 'Volás hacia donde estás mirando.'], [D.alto, 'Flechas', 'Subís y bajás.'], [D.toque, 'Tocar un cartel', 'Te lleva a esa nube y te cuenta qué es.']]
  : m === 'camara' ? [[D.celu, 'Levantá el celular', 'Apuntá al cielo, como para sacar una foto.'], [D.mira, 'El círculo del medio', 'Lo que quede ahí es la nube que te cuenta abajo.'], [D.sol, 'Si no coincide', 'Tocá «Calibrar» o arrastrá con el dedo.']]
  : [[D.uno, dedo ? 'Un dedo' : 'Arrastrar', 'Mirás para todos lados.'], [D.mira, 'El círculo del medio', 'Lo que quede ahí es la nube que te cuenta abajo.'], [D.toque, 'Tocar un cartel', 'Te cuenta qué nube es y a qué altura está.']];
const TITULO: Record<Modo, string> = { nubes: 'Cómo moverte', camara: '¿Qué nube es esa?', cielo: 'El cielo de tu zona' };
const clave = (m: Modo) => `nb.td.guia.${m}`;

export const vista = (m: Modo) => { try { return !!localStorage.getItem(clave(m)); } catch { return true; } };
export const marcar = (m: Modo) => { try { localStorage.setItem(clave(m), '1'); } catch { /* Sin guardado, sale de nuevo. */ } };
/** `empezar`: es la primera vez con la cámara, y ese toque es el que pide los permisos. */
export function guia(m: Modo, empezar: boolean): string {
  return `<div class="td-guia-c" role="dialog" aria-label="${TITULO[m]}"><h2>${TITULO[m]}</h2><ul>${pasos(m, matchMedia('(pointer: coarse)').matches).map(([d, t, x]) => `<li>${trazo(d, 26)}<div><b>${t}</b><span>${x}</span></div></li>`).join('')}</ul><button type="button" class="td-si" data-t="guia-x">${empezar ? 'Empezar' : 'Entendido'}</button>${empezar ? '<small>El celular te va a pedir permiso para la cámara y los sensores: tocá «Permitir». La imagen no sale de tu celular.</small>' : ''}</div>`;
}
