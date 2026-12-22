/** Lo que dice un sondeo, en palabras. Los cortes son los que Nubento ya usa con los modelos; la frase es nuestra. */
import type { Cuentas } from '../../shared/sondeo-calc.ts';
import { SUPERCELL_SHEAR_MS } from '../../shared/modelos.ts';

export const COLORES = { nada: '#64a5dc', algo: '#eab308', moderada: '#f97316', mucha: '#dc2626' } as const;
export const capeColorSondeo = (c: number | null) => (c === null ? '#94a3b8' : c < 100 ? COLORES.nada : c < 1000 ? COLORES.algo : c < 2500 ? COLORES.moderada : COLORES.mucha);
export const capeTexto = (c: number) => (c < 100 ? 'casi nada' : c < 1000 ? 'baja' : c < 2500 ? 'moderada' : c < 4000 ? 'fuerte' : 'extrema');

export function lectura(c: Cuentas): { titulo: string; texto: string } {
  if (!c.mez || !c.mas) return { titulo: 'El globo no llegó alto', texto: 'No pasó los 300 hPa (unos 9 km), así que no se puede calcular la energía para tormentas.' };
  const e = c.mez.cape, orden = c.cort6 !== null && c.cort6 >= SUPERCELL_SHEAR_MS;
  if (e < 100 && c.mas.cape < 500) return { titulo: 'Sin energía para tormentas', texto: 'A la hora del globo, el aire casi no tenía con qué armar tormentas.' };
  const tapa = -c.mez.cin;
  const t = e < 100 ? 'Hay energía, pero solo en una capa fina de aire' : e < 1000 ? 'Algo de energía para tormentas' : e < 2500 ? 'Buena energía para tormentas' : e < 4000 ? 'Mucha energía para tormentas' : 'Muchísima energía para tormentas';
  return {
    titulo: t,
    texto: `${tapa >= 100 ? 'Tiene una tapa fuerte: a esa hora costaba mucho que arranquen.' : tapa >= 25 ? 'Tiene algo de tapa: hace falta calor o un frente para que arranquen.' : 'Casi no tiene tapa que las frene.'}${c.cort6 === null ? '' : orden ? ' El viento cambia mucho con la altura: si se forman, se pueden organizar y ser severas.' : ' El viento cambia poco con la altura: si se forman, cuesta que se organicen.'}`,
  };
}
