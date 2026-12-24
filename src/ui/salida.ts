/** Ventana para guardar cosas (mapa, sondeo): primero lo que se elige, después cómo quedó, con Compartir y Descargar. */
import { compartir, descargar, sePuedeCompartir } from './entregar.ts';

export const trazo = (d: string, t = 20) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICO = {
  foto: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.6" cy="10" r="1.6"/><path d="m4 17.5 5-4.5 3.4 3 3.2-3.4 5 5"/>',
  animacion: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10.2 9.2v5.6l4.6-2.8z" fill="currentColor"/>',
  link: '<path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1.2 1.2"/><path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1.2-1.2"/>',
  bajar: '<path d="M12 4v11m-4.5-4.2L12 15.3l4.5-4.5"/><path d="M5 19.500h14"/>',
  compartir: '<path d="M12 15V4M8 7.5 12 3.700l4 3.8"/><path d="M6.5 11.500H5.500v8h13v-8h-1"/>',
  rayo: '<path d="M13.5 3 6 13.500h5L10 21l8-11h-5.200z"/>',
  megarrayo: '<path d="M2.500 9.500 7 13l3.500-5 4 6.500 3-4 4 3"/><circle cx="2.500" cy="9.500" r="1.2" fill="currentColor"/><circle cx="21.500" cy="13.500" r="1.2" fill="currentColor"/>',
  zona: '<path d="M5 7.500 13 4l6.500 5.500L17 19l-9.500-1.500z"/>',
  alerta: '<path d="M12 4.500 3.500 19h17z"/><path d="M12 10v4M12 16.500v.1"/>',
  camino: '<circle cx="6" cy="18" r="2.3"/><path d="M8 16.3 18 6.500M12.5 6h6v6"/>',
};

export interface Ventana {
  el: HTMLElement;
  /** Mientras trabaja: tapa todo y el fondo no cierra. */
  ocupada(si: boolean): void;
  cerrar(): void;
  alCerrar: (() => void) | null;
}
export function ventana(titulo: string): Ventana {
  document.querySelector('.cap-menu')?.remove();
  const m = document.createElement('div'), antes = document.activeElement as HTMLElement | null;
  m.className = 'cap-menu';
  m.innerHTML = `<div class="cap-box" role="dialog" aria-modal="true" aria-label="${titulo}"><header><h2>${titulo}</h2><button type="button" class="cap-x" aria-label="Cerrar">✕</button></header><div class="cap-in"></div></div>`;
  document.body.append(m);
  const v: Ventana = {
    el: m.querySelector('.cap-in')!,
    ocupada: (si) => m.classList.toggle('ocupada', si),
    cerrar: () => {
      v.alCerrar?.();
      m.remove();
      antes?.focus?.({ preventScroll: true });
    },
    alCerrar: null,
  };
  m.addEventListener('click', (e) => {
    if ((e.target === m && !m.classList.contains('ocupada')) || (e.target as Element).closest('.cap-x')) v.cerrar();
  });
  m.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return v.cerrar();
    if (e.key !== 'Tab') return;
    const fs = [...m.querySelectorAll<HTMLElement>('button:not(:disabled), video')], i = e.shiftKey ? 0 : fs.length - 1;
    if (document.activeElement === fs[i]) {
      e.preventDefault();
      fs[fs.length - 1 - i]!.focus();
    }
  });
  m.querySelector<HTMLElement>('.cap-x')!.focus({ preventScroll: true });
  return v;
}

const peso = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${(b / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`);
/** Muestra cómo quedó. Compartir va en un toque aparte: después de armar el video el navegador ya no deja abrirlo solo. */
export function resultado(v: Ventana, a: { blob: Blob; nombre: string }, otra?: () => void) {
  const url = URL.createObjectURL(a.blob), puede = sePuedeCompartir(a.blob, a.nombre);
  v.el.innerHTML = `${a.blob.type.startsWith('video') ? `<video class="cap-ver" src="${url}" autoplay loop muted playsinline controls></video>` : `<img class="cap-ver" src="${url}" alt="Así quedó">`}
    <p class="cap-peso">${a.blob.type.split('/')[1]!.toUpperCase()} · ${peso(a.blob.size)}</p>
    <div class="cap-2">${puede ? `<button type="button" class="cap-ok" data-s="compartir">${trazo(ICO.compartir)}Compartir</button>` : ''}<button type="button" class="${puede ? 'cap-sec' : 'cap-ok'}" data-s="bajar">${trazo(ICO.bajar)}Descargar</button></div>
    ${otra ? '<button type="button" class="cap-txt" data-s="otra">Hacer otra</button>' : ''}`;
  const soltar = () => URL.revokeObjectURL(url);
  v.alCerrar = soltar;
  v.el.onclick = (e) => {
    const s = (e.target as Element).closest<HTMLElement>('[data-s]')?.dataset.s;
    if (s === 'compartir') void compartir(a.blob, a.nombre);
    if (s === 'bajar') descargar(a.blob, a.nombre);
    if (s === 'otra') {
      soltar();
      v.alCerrar = null;
      otra!();
    }
  };
  v.el.querySelector<HTMLElement>('.cap-ok')!.focus({ preventScroll: true });
}
