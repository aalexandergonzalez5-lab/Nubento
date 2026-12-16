/**
 * Marca de Nubento (nube, rayo y ondas de radar) en SVG, dibujada a partir del logo del proyecto para poder
 * animar cada parte: las ondas "emiten" como un radar y el rayo destella. Las animaciones están en styles.css
 * y se apagan con la opción "Animaciones" o con la preferencia del sistema de reducir movimiento.
 */
let n = 0;

export function markSvg(cls = '', label = ''): string {
  const id = `nbm${n++}`;
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="nb-mark ${cls}" viewBox="0 0 64 64" ${a11y}>
  <defs>
    <linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2479ea"/><stop offset="1" stop-color="#0b2c72"/></linearGradient>
    <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd84a"/><stop offset="1" stop-color="#ff960c"/></linearGradient>
  </defs>
  <rect class="m-bg" width="64" height="64" rx="15" fill="#04102e"/>
  <g fill="none" stroke-linecap="round">
    <path class="m-arc m-a1" d="M38.5 17.5a10 10 0 0 1 8.5 9.5" stroke="#1f6fe5" stroke-width="2.6"/>
    <path class="m-arc m-a2" d="M38.5 11.5a16 16 0 0 1 14.5 15" stroke="#2f8cf2" stroke-width="2.6"/>
    <path class="m-arc m-a3" d="M38 5.5a22 22 0 0 1 19.5 26" stroke="#4fbcff" stroke-width="2.8"/>
  </g>
  <circle class="m-blip" cx="47.6" cy="20.6" r="2.5" fill="#62d2ff"/>
  <path class="m-cloud" d="M17.5 40.5h23.5a6.2 6.2 0 0 0 .6-12.4 9.3 9.3 0 0 0-17.6-3.4 7.9 7.9 0 0 0-6.5 15.8z" fill="url(#${id}c)" stroke="#f4f8ff" stroke-width="3" stroke-linejoin="round"/>
  <path class="m-bolt" d="M33.5 27.5 23.8 40h6.4l-4.4 11.5L39.4 36h-6.6l3.9-8.5z" fill="url(#${id}b)" stroke="#04102e" stroke-width="1.6" stroke-linejoin="round"/>
</svg>`;
}
