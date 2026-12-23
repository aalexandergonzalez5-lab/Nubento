/** Lo que se baja al abrir la pestaña Sondeos. */
import { resultado, ventana } from '../ui/salida.ts';
import { alAbrir, alAbrirAnalisis, alAbrirGuia } from './panel.ts';
import { elegirParcela, perfilEnPantalla, type Cual } from './skewt.ts';

export { sondeosTab } from './panel.ts';
export { leerSkewt } from './skewt.ts';

// Qué parcela se dibuja y qué está abierto se guarda acá porque el panel se vuelve a armar seguido.
document.addEventListener('click', (e) => {
  const t = e.target as Element, b = t.closest<HTMLElement>('[data-sk-parc]');
  if (b) return elegirParcela(b, b.dataset.skParc as Cual);
  const q = perfilEnPantalla();
  if (!q) return;
  const p = t.closest<HTMLElement>('[data-sk-nubi]')?.dataset.skNubi;
  if (p) return void document.dispatchEvent(new CustomEvent('nb-nubi', { detail: { q: p, sondeo: { id: q.estacion.id, t: q.sondeo.t, nombre: q.estacion.nombre }, lat: q.estacion.lat, lon: q.estacion.lon } }));
  if (t.closest('[data-sk-bajar]')) void bajar(q);
});
document.addEventListener('toggle', (e) => {
  const d = e.target as HTMLDetailsElement;
  if (d.matches?.('.sk-niv')) alAbrir(d.open);
  if (d.matches?.('.sk-guia')) alAbrirGuia(d.open);
  if (d.matches?.('.sk-ana')) alAbrirAnalisis(d.open);
}, true);

async function bajar(q: NonNullable<ReturnType<typeof perfilEnPantalla>>) {
  const v = ventana('Imagen del sondeo');
  v.el.innerHTML = '<div class="cap-va"><p class="cap-msg" aria-live="polite">Armando la imagen…</p><progress></progress></div>';
  let cerrada = false;
  v.alCerrar = () => (cerrada = true);
  try {
    const a = await (await import('./lamina.ts')).lamina(q);
    if (!cerrada) resultado(v, a);
  } catch (err) {
    console.error('lamina', err);
    v.el.innerHTML = '<p class="cap-msg">No se pudo armar la imagen. Cerrá y probá de nuevo.</p>';
  }
}
