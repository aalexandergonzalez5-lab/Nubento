/**
 * El resumen de una mirada: para qué tipo de tormentas daba el aire que midió el globo. Escala, cortes y palabras de Nubento,
 * apoyados en el análisis (sondeo-analisis.ts), así no se contradicen. No es un pronóstico: vale si se forma una tormenta.
 */
import { ORG_SHEAR_MS, SUP_CAPE, SUPERCELL_SHEAR_MS, type Chance } from './modelos.ts';
import { analizar, type Punto } from './sondeo-analisis.ts';
import type { Cuentas } from './sondeo-calc.ts';
import { lugarEnBarra, nivelDe } from './sondeo-niveles.ts';

/** Las siglas del recuadro, de menos a más, y las de cada peligro. Se explican en la guía de la lista de sondeos. */
export const SIGLAS = ['NULO', 'COM', 'FTE', 'SVR'] as const;
export const SIGLA_PELIGRO = { GRZ: 'Granizo', RAF: 'Ráfagas', SUP: 'Superceldas', LLV: 'Lluvia fuerte' } as const;
export type Peligro = keyof typeof SIGLA_PELIGRO;
const TITULO = ['Sin fuerza para tormentas', 'Tormentas comunes', 'Tormentas fuertes', 'Tormentas severas'] as const;
export interface Tipo {
  n: Chance;
  titulo: string;
  texto: string;
  /** Lo más favorable y lo que le sigue, en siglas (hasta dos); vacío si nada llegaba a favorable. */
  top: Peligro[];
}

/** Qué tan bueno era el aire para superceldas: energía y viento que cambia con la altura, juntos. */
function supercelda(c: Cuentas): Chance {
  const cape = c.mas?.cape ?? 0, v = c.cort6 ?? 0;
  return v < ORG_SHEAR_MS || cape < 500 ? 0 : v < SUPERCELL_SHEAR_MS || cape < SUP_CAPE ? 1 : cape >= 2 * SUP_CAPE && (nivelDe('hel3', c.hel3)?.n ?? 0) >= 2 ? 3 : 2;
}

/** null: el globo no llegó tan alto como para calcular la energía. */
export function tipoDe(c: Cuentas, xs: Punto[] = analizar(c)): Tipo | null {
  const m = c.mez, mu = c.mas;
  if (!m || !mu) return null;
  if (m.cape < 100 && mu.cape < 500) return { n: 0, titulo: TITULO[0], texto: 'A la hora del globo, el aire casi no tenía energía.', top: [] };
  const de = (id: Punto['id']) => xs.find((x) => x.id === id), n = (id: Punto['id']) => de(id)?.n ?? 0;
  const s = supercelda(c), g = n('granizo'), r = n('rafagas'), org = (c.cort6 ?? 0) >= ORG_SHEAR_MS, e = n('energia');
  let k: Chance = g >= 2 || s >= 2 || r === 3 || (r === 2 && org) || (e >= 2 && org) ? 2 : 1;
  // Severas: supercelda posible con energía de sobra cerca del suelo, y algo más que la acompañe.
  if (s >= 2 && e >= 2 && (g >= 2 || r === 3 || s === 3)) k = 3;
  const tapa = nivelDe('cin', m.cape >= 100 ? m.cin : mu.cin)?.n ?? 0;
  const fuerte = k > 1, texto = tapa === 3 ? `La tapa era muy fuerte: lo más probable era que no se formen.${fuerte ? ' Si alguna lo lograba, podía ser fuerte.' : ''}` : `${k === 1 ? 'Si se formaban, lo más probable eran tormentas comunes: lluvia, rayos y algo de viento.' : k === 2 ? 'Si se formaban, alguna podía ser fuerte.' : 'Si se formaban, podían ser severas.'} ${['Casi no había tapa: podían arrancar con poco.', 'Hacía falta calor o un frente para que arranquen.', 'La tapa era fuerte: costaba que arranquen.'][tapa]}`;
  // Con una tapa así, un escalón menos.
  if (tapa === 3 && fuerte) k = (k - 1) as Chance;
  // Primero lo de nivel más alto; si empatan, lo que más lejos llega en su barra.
  const ps: { s: Peligro; n: number; l: number }[] = [{ s: 'SUP', n: s, l: Math.min(lugarEnBarra('cort6', c.cort6 ?? 0), lugarEnBarra('cape', mu.cape)) }];
  for (const [id, sg] of [['granizo', 'GRZ'], ['rafagas', 'RAF'], ['lluvia', 'LLV']] as const) { const x = de(id); if (x) ps.push({ s: sg, n: x.n, l: x.medida ? lugarEnBarra(x.medida.k, x.medida.v) : 0 }); }
  const top = ps.filter((x) => x.n >= 2).sort((a, b) => b.n - a.n || b.l - a.l).slice(0, 2).map((x) => x.s);
  return { n: k, titulo: TITULO[k], texto, top };
}
