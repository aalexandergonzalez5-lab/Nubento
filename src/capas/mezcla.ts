/**
 * Lectura de un punto con todos los datos juntos (los da el servidor en /api/satelite/punto): la lluvia estimada, los
 * rayos del GLM a menos de 10 km en los últimos 15 min, el tope que sobresale a menos de 15 km, la temperatura del tope
 * y qué cae (lluvia, nieve…) según los modelos. Si hay rayos cerca es una tormenta (así la define la OMM), llueva o no justo ahí;
 * y con un tope que sobresale del yunque (Bedka y otros 2010), U/V fría o muchos rayos pasa a fuerte, muy fuerte o severa.
 */
import { clasePor, CLASE_TEXT, electrico, type Clase } from '../../shared/peligros.ts';
import { rainWord } from '../../shared/lluvia.ts';
import { PTYPE_WORD, type PrecipType } from '../../shared/tipo-precip.ts';
import { irWord } from '../../shared/satelite.ts';
import { accWord, fmtMm, type Horas } from './productos.ts';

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
  /** Lluvia estimada (mm/h) y la hora de esa imagen. */
  rr: number | null;
  /** Cuánto de lo que dice el satélite midieron las estaciones de la zona en 24 h (0,1: la décima parte). */
  rrF?: number | null;
  rrT?: string | null;
  /** Lluvia estimada que se sumó en 1, 3 y 24 h (mm). */
  acum?: Record<'1' | '3' | '24', number | null> | null;
  tipo: PrecipType | null;
  /** Rayos a menos de 10 km en los últimos `windowMin` min (null: no hay datos de rayos de esa hora). */
  rayos: { n: number; windowMin: number; lastMin: number | null } | null;
  /** Tope que sobresale a menos de 15 km. */
  ot: { btK: number; anvilK: number; flashes: number | null; km: number; uv: { diffK: number; km: number } | null } | null;
}

/** Tormenta si hay rayos cerca (o un tope que sobresale), y qué tan fuerte es. null: no es una tormenta. */
export function stormClass(ctx: PointCtx | null): Clase | null {
  if (!ctx || (!ctx.ot && !ctx.rayos?.n)) return null;
  return clasePor((ctx.ot ? 1 : 0) + (ctx.ot?.uv ? 1 : 0), electrico((ctx.rayos?.n ?? 0) / Math.max(1, ctx.rayos?.windowMin ?? 1)), !!ctx.ot && ctx.ot.anvilK - ctx.ot.btK >= 10);
}

const C = (k: number) => Math.round(k - 273.15);

/** Por qué se dice «tormenta» o «tormenta fuerte» (para la letra chica). */
export function stormWhy(ctx: PointCtx): string[] {
  const out: string[] = [];
  if (ctx.rayos && ctx.rayos.n > 0)
    out.push(`Tormenta: ${ctx.rayos.n} ${ctx.rayos.n === 1 ? 'rayo' : 'rayos'} a menos de 10 km en los últimos ${ctx.rayos.windowMin} min (satélite GOES-19, ±10 km).`);
  if (ctx.ot) out.push(`Más fuerte: tope que sobresale del yunque a ${ctx.ot.km} km (${C(ctx.ot.btK)} °C, ${Math.round(ctx.ot.anvilK - ctx.ot.btK)} °C más frío que el yunque; método de Bedka y otros 2010): corriente ascendente muy intensa, la que sostiene el granizo.`);
  if (ctx.ot?.uv)
    out.push(`U/V fría: zona ${Math.round(ctx.ot.uv.diffK)} °C más cálida que el tope a ${Math.round(ctx.ot.uv.km)} km, viento abajo y rodeada de yunque frío. En EE.UU., el 76 % de las tormentas con esta señal detectada dieron tiempo severo (granizo grande, viento fuerte o tornado).`);
  return out;
}

/** Lo grande de la tarjeta con la lluvia apagada: tormenta o el tope de la nube. */
export function satHeadline(ctx: PointCtx | null): Titular | null {
  if (!ctx) return null;
  const cls = stormClass(ctx);
  if (cls !== null) {
    const bits = [ctx.rayos && ctx.rayos.n > 0 ? `${ctx.rayos.n} rayos en ${ctx.rayos.windowMin} min` : '', ctx.tC !== null ? `tope ${Math.round(ctx.tC)} °C` : ''].filter(Boolean);
    if (ctx.ot?.uv) bits.unshift('U fría');
    return { value: CLASE_TEXT[cls], word: bits.join(' · '), notes: stormWhy(ctx) };
  }
  if (ctx.tC === null) return null;
  return { value: `${Math.round(ctx.tC)} °C`, word: `tope de nube: ${irWord(ctx.tC)}`, notes: [] };
}

export interface Titular {
  value: string;
  unit?: string;
  word: string;
  notes: string[];
}

/** Si en la zona el satélite viene dando bastante más que las estaciones, se dice. */
export const exagera = (ctx: PointCtx | null): string | null =>
  ctx?.rrF && ctx.rrF < 0.5 ? `En las últimas 24 h el satélite estimó por esta zona ~${Math.round(1 / ctx.rrF)} veces más lluvia que la que midieron las estaciones oficiales: probablemente llueva menos de lo que marca el color.` : null;

/** Lo grande de la tarjeta con la lluvia del momento prendida. null: no hay estimación para ese punto. */
export function lluviaHeadline(ctx: PointCtx | null): Titular | null {
  if (!ctx || ctx.rr === null) return null;
  const cls = stormClass(ctx), notes = cls !== null ? stormWhy(ctx) : [];
  const head = cls !== null ? CLASE_TEXT[cls] : '';
  if (ctx.rr < 0.1) return { value: 'Sin lluvia', word: head ? `${head} cerca` : 'en este punto', notes };
  const tipo = ctx.tipo && ctx.tipo !== 'lluvia' ? ctx.tipo : null;
  if (tipo) notes.push('Tipo de precipitación: según la temperatura y la humedad que dan los modelos a esa hora (criterio de Nubento, sacado de 75 mil observaciones de aeropuertos de Argentina y Chile). No es una medición. Los mm son de agua, lo que daría derretida.');
  if (tipo === 'graupel') notes.push('Graupel: bolitas blancas y blandas. Es posible porque hace frío y hay rayos cerca; también puede caer lluvia o nieve.');
  const w = tipo ? PTYPE_WORD[tipo] : rainWord(ctx.rr);
  if (exagera(ctx)) notes.push(exagera(ctx)!);
  // En palabras: el número del momento no es confiable (los acumulados sí se ajustan con estaciones).
  return { value: w[0].toUpperCase() + w.slice(1), word: `${head ? `${head} · ` : ''}estimada por satélite`, notes };
}

/** Lo grande con el acumulado prendido. */
export function acumHeadline(ctx: PointCtx | null, h: Horas): Titular | null {
  const v = ctx?.acum?.[String(h) as '1' | '3' | '24'];
  if (v === null || v === undefined) return null;
  const cuando = h === 1 ? 'en la última hora' : `en las últimas ${h} horas`;
  if (v < 0.5) return { value: v < 0.1 ? 'Sin lluvia' : '< 0,5', unit: v < 0.1 ? undefined : 'mm', word: cuando, notes: [] };
  return { value: `~${fmtMm(v)}`, unit: 'mm', word: `${accWord(v)} · ${cuando}`, notes: [] };
}
