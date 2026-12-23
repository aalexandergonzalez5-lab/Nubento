/**
 * Seguimiento de una tormenta para una persona: un solo hilo de avisos, no uno por cada dato nuevo.
 *
 *   1. «Viene una tormenta»: su camino pasa por tu zona. Dice qué puede traer y a qué hora llega.
 *   2. «Ya llega»: está a 15 km o menos (o a 20 min). Corto.
 *   3. El final, sin sonido: ya pasó, se debilitó o se desvió.
 *
 * En el medio, como mucho uno más: si pasa de común a fuerte. Es un hilo por persona y no por tormenta, porque el
 * satélite le cambia el número a una nube cada vez que se une o se parte. Una tormenta cerca que no viene no avisa.
 *
 * Las distancias y los tiempos son elecciones de Nubento, no umbrales científicos.
 */
import type { Clase } from '../../shared/peligros.ts';
import type { PushPayload } from '../../shared/avisos-push.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { NearLightning } from '../../shared/rayos.ts';

const MIN = 60_000;
export const LLEGA_KM = 15;
export const LLEGA_MIN = 20;
/** El rumbo sale de comparar dos imágenes: se espera otra (10 min) antes de avisar, salvo que falte poco. */
const CONFIRMAR_MS = 8 * MIN;
const SIN_ESPERA_MIN = 30;
/** Dos imágenes seguidas sin amenaza antes de decir que terminó. */
const FIN_MS = 20 * MIN;
/** Después de un final, otra tormenta común no vuelve a avisar por 1 h (una fuerte sí). */
const PAUSA_MS = 60 * MIN;
/** Nube encima, pero los rayos más cercanos están lejos: es el borde de la nube, no la tormenta. */
const RAYOS_KM = 25;
/** Con el servidor mucho tiempo sin mirar, el final ya no le sirve a nadie. */
const VIEJO_MS = 3 * 60 * MIN;

export interface Hilo {
  /** 0 en observación (sin avisar) · 1 avisado que viene · 2 avisado que llega. */
  e: 0 | 1 | 2;
  /** Desde cuándo se la sigue y cuándo salió el último aviso. */
  t0: number;
  ta: number;
  /** Tormenta del satélite que se está siguiendo (null: vista solo por la lluvia estimada y los rayos). */
  id: number | null;
  /** Ya se avisó como fuerte. */
  f: boolean;
  /** Ya se avisó como severa. */
  sev?: boolean;
  /** Desde cuándo no hay amenaza. */
  sin: number | null;
}
export interface MemoriaTormenta {
  hilo?: Hilo | null;
  fin?: { t: number; paso: boolean } | null;
}

/** Lo que amenaza ahora a la persona, ya resumido. */
export interface Amenaza {
  id: number | null;
  km: number;
  eta: number | null;
  fuerte: boolean;
  clase: Clase;
  /** Título según el momento, donde está y riesgos, ya escritos. */
  que: string;
  donde: string;
  riesgos: string;
  consejo: string;
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires', hour12: false });
const de5 = (m: number) => Math.max(5, Math.round(m / 5) * 5);

export function seguir(mem: MemoriaTormenta, a: Amenaza | null, x: { now: number; near: NearLightning | null; storms: SatStorm[] | null; url: string; sat?: number | null }): PushPayload | null {
  const { now } = x;
  const base = { tag: 'tormenta', url: x.url };
  const visto = x.sat ? `\n🛰️ Satélite de las ${hora(x.sat)}` : '';
  let h = mem.hilo ?? null;

  if (a) {
    h ??= mem.hilo = { e: 0, t0: now, ta: 0, id: a.id, f: false, sin: null };
    h.sin = null;
    h.id = a.id;
    const pausa = !!mem.fin && now - mem.fin.t < PAUSA_MS && !a.fuerte;
    const rayos = x.near?.complete ? !!x.near.nearest && x.near.nearest.km <= RAYOS_KM : true;
    const llega = (a.km <= LLEGA_KM || (a.eta !== null && a.eta <= LLEGA_MIN)) && rayos;
    const eta = a.eta === null ? null : de5(a.eta);
    const cuanto = a.km <= 1 ? '📍 Encima tuyo' : `📍 ${a.donde}${eta !== null ? ` · ~${eta} min` : ''}`;
    if (h.e < 2 && llega && !(pausa && mem.fin!.paso)) {
      // Si ya se avisó que venía, los riesgos ya los sabe; si es la primera noticia (o ahora es fuerte), van acá.
      const nueva = h.e === 0 || (a.fuerte && !h.f) || (a.clase === 3 && !h.sev);
      h.e = 2;
      h.ta = now;
      h.f ||= a.fuerte;
      h.sev ||= a.clase === 3;
      return { ...base, title: `${a.fuerte ? '⛈️' : '🌩️'} Ya llega a tu zona: ${a.que}`, body: [cuanto, nueva ? `Puede traer: ${a.riesgos}` : '', a.consejo].filter(Boolean).join('\n') + visto, important: a.fuerte };
    }
    if (h.e === 0 && a.eta !== null && !pausa && (now - h.t0 >= CONFIRMAR_MS || a.eta <= SIN_ESPERA_MIN)) {
      h.e = 1;
      h.ta = now;
      h.f = a.fuerte;
      h.sev = a.clase === 3;
      return { ...base, title: `${a.fuerte ? '⛈️' : '🌩️'} Viene una ${a.que} · llega ≈${hora(now + eta! * MIN)}`, body: `${cuanto}\nPuede traer: ${a.riesgos}${visto}` };
    }
    if (h.e > 0 && a.fuerte && (!h.f || (a.clase === 3 && !h.sev))) {
      h.f = true;
      h.sev ||= a.clase === 3;
      h.ta = now;
      return { ...base, title: a.clase === 3 ? '⛈️ La tormenta ahora es severa' : '⛈️ La tormenta se puso más fuerte', body: `${cuanto}\nPuede traer: ${a.riesgos}${visto}`, important: h.e === 2 };
    }
    return null;
  }

  if (!h) return null;
  if (h.e === 0) {
    mem.hilo = null;
    return null;
  }
  // Sin datos del satélite no se puede decir que terminó.
  if (!x.storms) return null;
  h.sin ??= now;
  if (now - h.sin < FIN_MS) return null;
  const llego = h.e === 2;
  // Con la tormenta ya encima, «pasó» recién cuando hay media hora sin rayos cerca.
  if (llego && x.near && (!x.near.complete || x.near.within) && now - h.sin < VIEJO_MS) return null;
  const sigue = h.id !== null && x.storms.some((s) => s.id === h!.id);
  const tarde = now - h.sin > VIEJO_MS;
  mem.hilo = null;
  mem.fin = { t: now, paso: llego };
  if (tarde) return null;
  const fin = llego
    ? { title: '✅ La tormenta ya pasó', body: x.near?.complete ? 'El satélite no ve rayos cerca tuyo hace 30 min.' : 'Ya no se la ve sobre tu zona.' }
    : sigue
      ? { title: '↪️ La tormenta se desvió', body: 'En las últimas imágenes del satélite ya no va a tu zona.' }
      : { title: '✅ La tormenta se debilitó', body: 'El satélite ya no la ve como tormenta. Puede quedar algo de lluvia.' };
  return { ...base, ...fin, silent: true };
}
