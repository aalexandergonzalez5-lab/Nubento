/** Lo que se baja al abrir la pestaña Sondeos. */
import { alAbrir } from './panel.ts';
import { elegirParcela, type Cual } from './skewt.ts';

export { sondeosTab } from './panel.ts';
export { leerSkewt } from './skewt.ts';

// Qué parcela se dibuja y si la tabla de niveles está abierta: se guarda acá porque el panel se vuelve a armar seguido.
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('[data-sk-parc]');
  if (b) elegirParcela(b, b.dataset.skParc as Cual);
});
document.addEventListener('toggle', (e) => {
  const d = e.target as HTMLElement;
  if (d.matches?.('.sk-niv')) alAbrir((d as HTMLDetailsElement).open);
}, true);
