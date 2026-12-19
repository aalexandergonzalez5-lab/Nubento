/**
 * Lectura de un punto con todos los datos juntos: el radar dice cuánto llueve, pero si hay rayos cerca es una
 * tormenta (así la define la OMM: se oyen truenos o se ven rayos), aunque el radar la vea débil en ese punto. Y si
 * además hay un tope que sobresale del yunque (Bedka y otros 2010), es una tormenta fuerte.
 *
 * Los datos de afuera del radar los da el servidor en /api/satelite/punto (rayos del GLM a menos de 10 km en los
 * últimos 15 min, tope que sobresale a menos de 15 km, temperatura del tope, tipo de precipitación del GFS).
 */
import type { PrecipType } from '../../shared/tipo-precip.ts';
import { irWord } from '../../shared/satelite.ts';

export interface PointCtx {
  frame: string | null;
  /** Temperatura del tope de la nube (°C). */
  tC: number | null;
  /** Vapor de agua (°C, canal 9); solo si alguien lo está mirando (el servidor lo baja a pedido). */
  wvC?: number | null;
  /** CAPE (J/kg) y LI (K) del GOES-19 en el punto (solo cielo despejado). */
  dsi?: { cape: number; li: number; time: string } | null;
  /** Cambio del tope (°C) en los últimos `minutes` min: negativo = se enfría (la nube crece). */
  tend?: { dC: number; minutes: number; nowC: number } | null;
  rr: number | null;
  tipo: PrecipType | null;
  /** Rayos a menos de 10 km en los últimos `windowMin` min (null: no hay datos de rayos de esa hora). */
  rayos: { n: number; windowMin: number; lastMin: number | null } | null;
  /** Tope que sobresale a menos de 15 km. */
  ot: { btK: number; anvilK: number; flashes: number | null; km: number; uv: { diffK: number; km: number } | null } | null;
}

export type StormClass = 'tormenta' | 'fuerte' | null;

/** Tormenta si hay rayos cerca; fuerte si además (o solo) hay un tope que sobresale. */
export function stormClass(ctx: PointCtx | null): StormClass {
  if (!ctx) return null;
  if (ctx.ot) return 'fuerte';
  return (ctx.rayos?.n ?? 0) > 0 ? 'tormenta' : null;
}

const C = (k: number) => Math.round(k - 273.15);

/** Por qué se dice «tormenta» o «tormenta fuerte» (para la letra chica). */
export function stormWhy(ctx: PointCtx): string[] {
  const out: string[] = [];
  if (ctx.rayos && ctx.rayos.n > 0)
    out.push(`Tormenta: ${ctx.rayos.n} ${ctx.rayos.n === 1 ? 'rayo' : 'rayos'} a menos de 10 km en los últimos ${ctx.rayos.windowMin} min (satélite GOES-19, ±10 km).`);
  if (ctx.ot) out.push(`Fuerte: tope que sobresale del yunque a ${ctx.ot.km} km (${C(ctx.ot.btK)} °C, ${Math.round(ctx.ot.anvilK - ctx.ot.btK)} °C más frío que el yunque; método de Bedka y otros 2010): corriente ascendente muy intensa, la que sostiene el granizo.`);
  if (ctx.ot?.uv)
    out.push(`U/V fría: zona ${Math.round(ctx.ot.uv.diffK)} °C más cálida que el tope a ${Math.round(ctx.ot.uv.km)} km, viento abajo y rodeada de yunque frío. En EE.UU., el 76 % de las tormentas con esta señal detectada dieron tiempo severo (granizo grande, viento fuerte o tornado).`);
  return out;
}

/**
 * La palabra del radar con lo que agregan los rayos y el satélite: «lluvia débil a moderada» con rayos cerca pasa a
 * «Tormenta · lluvia débil a moderada». `dbz`: reflectividad en el punto (null si no es de reflectividad).
 */
export function mixWord(radarWord: string, dbz: number | null, ctx: PointCtx | null): { word: string; notes: string[] } {
  const cls = stormClass(ctx);
  if (!cls || !ctx) return { word: radarWord, notes: [] };
  const head = cls === 'fuerte' ? 'Tormenta fuerte' : 'Tormenta';
  const rest = radarWord.replace(/,?\s*tormenta$/i, '').trim();
  const notes = stormWhy(ctx);
  if (dbz !== null && dbz < 35) notes.push('El radar la ve débil en este punto: la parte más fuerte puede estar a unos km, o el haz pasar por encima de la nube lejos del radar.');
  return { word: rest ? `${head} · ${rest}` : head, notes };
}

/** Lo grande de la tarjeta cuando no hay radar (apagado o fuera de alcance): tormenta o el tope de la nube. */
export function satHeadline(ctx: PointCtx | null): { value: string; word: string; notes: string[] } | null {
  if (!ctx) return null;
  const cls = stormClass(ctx);
  if (cls) {
    const bits = [ctx.rayos && ctx.rayos.n > 0 ? `${ctx.rayos.n} rayos en ${ctx.rayos.windowMin} min` : '', ctx.tC !== null ? `tope ${Math.round(ctx.tC)} °C` : ''].filter(Boolean);
    if (ctx.ot?.uv) bits.unshift('U fría');
    return { value: cls === 'fuerte' ? 'Tormenta fuerte' : 'Tormenta', word: bits.join(' · '), notes: stormWhy(ctx) };
  }
  if (ctx.tC === null) return null;
  return { value: `${Math.round(ctx.tC)} °C`, word: `tope de nube: ${irWord(ctx.tC)}`, notes: [] };
}

/** Tope de nube más cálido que esto: no hay nube que pueda llover (o es muy baja y fina). */
export const NOISE_WARM_C = 10;
/** Con eco quieto: si además el tope es más cálido que esto, no hay una nube de lluvia profunda encima. */
export const NOISE_STILL_C = -15;

/**
 * ¿El eco del punto es ruido (terreno, interferencia, aves, insectos) y no lluvia? Criterio de Nubento:
 * - nunca si hay rayos o un tope que sobresale (eso es una tormenta);
 * - sí si el satélite no ve nube que pueda llover encima (tope ≥ 10 °C);
 * - sí si el eco está quieto (mismo lugar y fuerza parecida en los últimos barridos) y no hay una nube profunda
 *   encima (tope > −15 °C o sin dato del satélite). La lluvia se mueve; el terreno y las antenas no.
 * Devuelve las razones (para la letra chica) o null.
 */
export function noiseReasons(ctx: PointCtx | null, still: boolean): string[] | null {
  if (stormClass(ctx)) return null;
  const tC = ctx?.tC ?? null;
  const out: string[] = [];
  if (tC !== null && tC >= NOISE_WARM_C) out.push(`El satélite no ve una nube que pueda llover acá (tope a ${Math.round(tC)} °C).`);
  if (still && (tC === null || tC > NOISE_STILL_C))
    out.push('El eco está quieto: el mismo lugar y la misma fuerza en los últimos barridos. La lluvia se mueve; el terreno, edificios y antenas no.');
  if (!out.length) return null;
  out.push('Sin rayos cerca. Por eso Nubento lo toma como ruido del radar (eco falso), no como lluvia. Con el filtro de ruido prendido casi no aparece.');
  return out;
}
