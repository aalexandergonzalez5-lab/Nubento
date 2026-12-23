/**
 * Que el mapa ande fluido en cualquier celular. Se mide cuánto tarda cada cuadro mientras se lo mueve y, si el equipo
 * no llega, se baja un escalón la densidad de píxeles (lo que más pesa en la placa de video). Lo aprendido se recuerda.
 */
import type { Map as MlMap } from 'maplibre-gl';

const ESCALONES = [2, 1.5, 1.25, 1];
const CLAVE = 'nb.fluidez', DURA = 14 * 86_400_000;
/** Más que esto por cuadro (menos de ~35 por segundo) se nota trabado. */
const LENTO_MS = 28;
/** Cuadros que hacen falta para decidir. */
const MUESTRA = 24;

/** ¿Equipo modesto? Por la memoria y los núcleos que informa el navegador (iPhone no informa memoria). */
export function equipoModesto(n: { deviceMemory?: number; hardwareConcurrency?: number }): boolean {
  return (n.deviceMemory ?? 8) <= 4 || (n.hardwareConcurrency ?? 8) <= 2;
}

/** Escalón que sigue según lo que tardaron los cuadros (null: se queda como está). */
export function bajar(actual: number, ms: number[]): number | null {
  if (ms.length < MUESTRA) return null;
  const m = [...ms].sort((a, b) => a - b)[ms.length >> 1];
  if (m <= LENTO_MS) return null;
  const abajo = ESCALONES.filter((e) => e < actual - 0.01);
  // Muy trabado: dos escalones de una.
  return abajo[m > LENTO_MS * 2 ? 1 : 0] ?? abajo.at(-1) ?? null;
}

const leer = (): number | null => {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as { px: number; t: number } | null;
    return x && Date.now() - x.t < DURA && ESCALONES.includes(x.px) ? x.px : null;
  } catch {
    return null;
  }
};

const inicial = typeof navigator !== 'undefined' && equipoModesto(navigator as never);
let aprendido = typeof localStorage === 'undefined' ? null : leer();

/** Equipo modesto, o que ya se vio que no llega: menos imágenes cargadas y nada de adornos animados. */
export const liviano = () => inicial || (aprendido !== null && aprendido < 1.5);

/** Densidad de píxeles para dibujar el mapa. */
export const densidad = () => Math.min(window.devicePixelRatio || 1, aprendido ?? (inicial ? 1.5 : 2));

export function marcarLiviano() {
  document.documentElement.classList.toggle('liviano', liviano());
}

/** Mira cómo anda el mapa mientras lo mueven con el dedo y ajusta la densidad cuando se queda quieto. */
export function vigilar(map: MlMap) {
  let ms: number[] = [], pedido = 0, antes = 0;
  const paso = (t: number) => {
    // Un corte largo suelto es otra cosa (la pestaña volvió, una descarga): no cuenta.
    if (antes && t - antes < 400) ms.push(t - antes);
    antes = t;
    pedido = requestAnimationFrame(paso);
  };
  map.on('movestart', (e) => {
    if (!(e as { originalEvent?: unknown }).originalEvent || pedido) return;
    antes = 0;
    pedido = requestAnimationFrame(paso);
  });
  map.on('moveend', () => {
    if (!pedido) return;
    cancelAnimationFrame(pedido);
    pedido = 0;
    const px = bajar(map.getPixelRatio(), ms);
    if (ms.length >= MUESTRA) ms = [];
    if (px === null) return;
    aprendido = px;
    try {
      localStorage.setItem(CLAVE, JSON.stringify({ px, t: Date.now() }));
    } catch {
      /* sin lugar: se vuelve a medir la próxima */
    }
    marcarLiviano();
    // Afuera del evento: cambiar la densidad también avisa que el mapa «se movió».
    setTimeout(() => map.isMoving() || map.getPixelRatio() <= px || map.setPixelRatio(px), 200);
  });
}
