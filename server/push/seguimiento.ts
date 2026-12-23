/**
 * Seguimiento de una tormenta para una persona: un solo hilo de avisos, no uno por cada dato nuevo.
 *
 *   1. «Viene una tormenta»: su camino pasa por tu zona y es probable que llegue. Dice qué puede traer y entre qué horas.
 *      Si no es seguro, «Tormenta cerca, podría llegar», y solo si está cerca. Una que se debilita no avisa.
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
import { ratoDe } from '../../shared/inicio.ts';
import type { NearLightning } from '../../shared/rayos.ts';

const MIN = 60_000;
export const LLEGA_KM = 15;
export const LLEGA_MIN = 20;
/** El rumbo sale de comparar dos imágenes: se espera otra (10 min) antes de avisar, salvo que falte poco. */
const CONFIRMAR_MS = 8 * MIN;
const SIN_ESPERA_MIN = 30;
/** Con más tiempo por delante, ni la hora ni que llegue son seguros. La que solo «podría llegar» se avisa más cerca. */
const AVISO_MIN = 60, PUEDE_MIN = 40;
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
  /** La última vez se la vio debilitarse. */
  baja?: boolean;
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
  /** Falso: podría llegar, pero no es seguro (server/nucleos.ts). Ausente: no se pudo medir. */
  firme?: boolean;
  baja?: boolean;
  fuerte: boolean;
  clase: Clase;
  /** Título según el momento, donde está y riesgos, ya escritos. */
  que: string;
  donde: string;
  riesgos: string;
  /** La frase de la notificación: probabilidades, sin valores. */
  aviso: string;
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires', hour12: false });
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function seguir(mem: MemoriaTormenta, a: Amenaza | null, x: { now: number; near: NearLightning | null; storms: SatStorm[] | null; url: string }): PushPayload | null {
  const { now } = x;
  const base = { tag: 'tormenta', url: x.url };
  let h = mem.hilo ?? null;

  if (a) {
    h ??= mem.hilo = { e: 0, t0: now, ta: 0, id: a.id, f: false, sin: null };
    h.sin = null;
    h.id = a.id;
    h.baja = a.baja;
    const puede = a.firme === false;
    const pausa = !!mem.fin && now - mem.fin.t < PAUSA_MS && !a.fuerte;
    const rayos = x.near?.complete ? !!x.near.nearest && x.near.nearest.km <= RAYOS_KM : true;
    const llega = (a.km <= LLEGA_KM || (a.eta !== null && a.eta <= LLEGA_MIN)) && rayos;
        // Los riesgos primero y todo corrido: con el aviso cerrado, el celu muestra un solo renglón.
    const cuerpo = `${a.aviso}. ${a.km <= 1 ? 'En tu zona' : a.donde}. Tocá para ver el detalle.`, dibujo = a.fuerte ? '⛈️' : '🌩️';
    if (h.e < 2 && llega && !(pausa && mem.fin!.paso)) {
      h.e = 2;
      h.ta = now;
      h.f ||= a.fuerte;
      h.sev ||= a.clase === 3;
      return { ...base, title: `${dibujo} Ya llega: ${a.que}`, body: cuerpo, important: a.fuerte };
    }
    if (h.e === 0 && a.eta !== null && !pausa && !a.baja && a.eta <= (puede ? PUEDE_MIN : AVISO_MIN) && (now - h.t0 >= CONFIRMAR_MS || a.eta <= SIN_ESPERA_MIN)) {
      h.e = 1;
      h.ta = now;
      h.f = a.fuerte;
      h.sev = a.clase === 3;
      return { ...base, title: puede ? `${dibujo} ${mayus(a.que)} cerca, podría llegar` : `${dibujo} Viene una ${a.que} · ${ratoDe(now, a.eta).map(hora).join(' a ')}`, body: cuerpo };
    }
    if (h.e > 0 && a.fuerte && (!h.f || (a.clase === 3 && !h.sev))) {
      h.f = true;
      h.sev ||= a.clase === 3;
      h.ta = now;
      return { ...base, title: `⛈️ La tormenta ahora es ${a.clase === 3 ? 'severa' : 'muy fuerte'}`, body: cuerpo, important: h.e === 2 };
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
  const sigue = !h.baja && h.id !== null && x.storms.some((s) => s.id === h!.id);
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
