/**
 * Un solo cartel flotante a la vez (repetición de un megarrayo, ficha de una tormenta…): abrir uno cierra el
 * anterior, y mientras hay uno abierto se esconden los avisos chicos que irían en el mismo lugar.
 */
let current: (() => void) | null = null;

export function claimPanel(close: () => void) {
  if (current && current !== close) {
    const prev = current;
    current = null;
    prev();
  }
  current = close;
  document.documentElement.classList.add('nb-panel');
}

export function releasePanel(close: () => void) {
  if (current !== close) return;
  current = null;
  document.documentElement.classList.remove('nb-panel');
}

/** Cierra el cartel abierto (p. ej. al tocar otro lugar del mapa). */
export function closePanel() {
  if (!current) return;
  const c = current;
  current = null;
  document.documentElement.classList.remove('nb-panel');
  c();
}
