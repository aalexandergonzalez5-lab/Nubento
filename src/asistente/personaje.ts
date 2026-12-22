/** El personaje de Nubento, dibujado en SVG a partir del logo (nube, antena de radar y rayo). Se anima en inicio.css. */
export type Animo = 'hola' | 'pensar' | 'alerta' | 'noche';

const N = '#0b1c3f';
const ojo = (x: number, arriba = false) => `<g class="nu-ojo"><ellipse cx="${x}" cy="104" rx="8" ry="10.5" fill="${N}"/><circle cx="${x + (arriba ? 3.6 : 2.6)}" cy="${arriba ? 98.5 : 100}" r="3.2" fill="#fff"/></g>`;
const linea = (d: string) => `<path d="${d}" fill="none" stroke="${N}" stroke-width="4.5" stroke-linecap="round"/>`;
const CARA: Record<Animo, string> = {
  hola: `${ojo(80)}${ojo(120)}<path d="M89 118q11 12 22 0z" fill="${N}" stroke="${N}" stroke-width="3" stroke-linejoin="round"/>`,
  pensar: `${ojo(80, true)}${ojo(120, true)}${linea('M94 121h12')}`,
  alerta: `${ojo(80)}${ojo(120)}${linea('M70 91l15-7M130 91l-15-7')}<ellipse cx="100" cy="122" rx="6" ry="6.5" fill="${N}"/>`,
  noche: linea('M71 104q9 8 18 0M111 104q9 8 18 0M94 120q6 4 12 0'),
};
const DICE: Record<Animo, string> = { hola: 'Nubi contento', pensar: 'Nubi pensando', alerta: 'Nubi en alerta', noche: 'Nubi durmiendo' };

/** `id`: distinto en cada lugar donde aparece, para que un degradado oculto no deje sin color a otro. */
export function nubiSvg(a: Animo, id = 'nu-g'): string {
  const rayo = `<path class="nu-rayo" d="M108 142 88 168h13l-8 22 28-32h-14l8-16z" fill="#ffb81c" stroke="${N}" stroke-width="3" stroke-linejoin="round"/>`;
  const brazo = '<path class="nu-brazo" d="M162 118q20-4 25-25" fill="none" stroke="#1b57c4" stroke-width="10" stroke-linecap="round"/>';
  return `<svg class="nu nu-${a}" viewBox="17 14 178 ${a === 'alerta' ? 182 : 134}" role="img" aria-label="${DICE[a]}">
    <defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="${a === 'alerta' ? '#9fb0cf' : '#bcd8fb'}"/></linearGradient></defs>
    ${a === 'alerta' ? rayo : ''}<g class="nu-cuerpo"><g class="nu-ondas" fill="none" stroke="${a === 'alerta' ? '#f0a010' : '#2f8cf2'}" stroke-width="5" stroke-linecap="round"><path d="M90 42a14 14 0 0 1 20 0"/><path d="M82 33a26 26 0 0 1 36 0"/><path d="M74 24a38 38 0 0 1 52 0"/></g>
    <path d="M100 66V52" stroke="#1b57c4" stroke-width="5"/><circle cx="100" cy="50" r="5" fill="#ffb81c"/>${a === 'hola' ? brazo : ''}
    <path d="M52 142a27 27 0 0 1-3-53.5a28 28 0 0 1 30-18a34 34 0 0 1 56 9a30 30 0 0 1 20 62.5z" fill="url(#${id})" stroke="#1b57c4" stroke-width="5" stroke-linejoin="round"/>
    <g fill="#ff8fa3" opacity=".55"><ellipse cx="64" cy="118" rx="8" ry="5"/><ellipse cx="136" cy="118" rx="8" ry="5"/></g>${CARA[a]}</g></svg>`;
}
