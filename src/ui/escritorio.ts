/** Cartelito en el celu: Nubento se usa más cómodo con el «modo escritorio» del navegador. Una vez por visita, o nunca más. */
const LS_NO = 'nb.escritorio.no';
const SS_VISTO = 'nb.escritorio.visto';

/** Navegador de celu sin el modo escritorio (con él prendido, el navegador se presenta como computadora). Instalada como app no hay menú. */
export const conviene = (ua: string, instalada: boolean) => !instalada && /Android.+Mobile|iPhone|iPod/.test(ua);

export function showEscritorio(host: HTMLElement) {
  const instalada = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!conviene(navigator.userAgent, instalada) || localStorage.getItem(LS_NO) || sessionStorage.getItem(SS_VISTO) || host.querySelector('.esc-c')) return;
  sessionStorage.setItem(SS_VISTO, '1');
  const como = /iPhone|iPod/.test(navigator.userAgent) ? 'Abrí el menú del navegador (en Safari, el botón al lado de la dirección) y elegí el sitio de escritorio.' : 'Tocá el menú <b>⋮</b> del navegador y marcá <b>«Sitio de escritorio»</b>.';
  const c = document.createElement('aside');
  c.className = 'esc-c';
  c.setAttribute('aria-label', 'Consejo');
  c.innerHTML = `<b class="esc-t">Más cómodo en modo escritorio</b><p>Te recomendamos usarlo: entra más mapa y más detalle. ${como}</p><div><button type="button" data-e="no">No mostrar más</button><button type="button" class="esc-ok" data-e="ok">Entendido</button></div>`;
  c.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-e]')?.dataset.e;
    if (!a) return;
    if (a === 'no') localStorage.setItem(LS_NO, '1');
    c.remove();
  });
  host.append(c);
}
