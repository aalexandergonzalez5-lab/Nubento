/** Extremas y acumulados de una estación a partir de sus lecturas, para elegir qué mostrar en el mapa. */
import type { ClaveResumen, PuntoHist, ResumenEst } from '../../../shared/estaciones.ts';
import { diaDe } from './registro.ts';

const HORA = 3600_000;
/** Parte de las horas que tiene que haber medido para dar una suma o una extrema de temperatura (criterio de Nubento). */
const COBERTURA = 0.8;
const VENTANAS: [ClaveResumen, number][] = [['mm3', 3], ['mm6', 6], ['mm12', 12], ['mm24', 24], ['mm48', 48], ['mm72', 72], ['mm7d', 168]];

/** `ps`: ordenadas por hora. Lo que no se puede saber bien no va. */
export function resumir(ps: PuntoHist[], now: number): ResumenEst {
  const r: ResumenEst = {};
  const hoy = diaDe(now);
  const medianoche = Date.parse(`${hoy}T00:00:00-03:00`);
  const mas = (k: ClaveResumen, v: number, t: number, menor = false) => {
    const a = r[k];
    if (!a || (menor ? v < a[0] : v > a[0])) r[k] = [v, t];
  };
  const xs = ps.filter((p) => p[0] > now - 170 * HORA && p[0] <= now + HORA / 6);

  // Temperatura de hoy: si faltan horas, la extrema pudo quedar en el hueco.
  const te = xs.filter((p) => p[0] >= medianoche && p[1] !== null);
  if (te.length && new Set(te.map((p) => Math.floor(p[0] / HORA))).size >= COBERTURA * ((te.at(-1)![0] - medianoche) / HORA))
    for (const p of te) {
      mas('tmax', p[1]!, p[0]);
      mas('tmin', p[1]!, p[0], true);
    }

  // Ráfagas: la más alta que se informó.
  for (const p of xs) {
    if (p[4] === null) continue;
    if (p[0] >= medianoche) mas('rafHoy', p[4], p[0]);
    if (p[0] > now - 24 * HORA) mas('raf24', p[4], p[0]);
    if (p[0] > now - 168 * HORA) mas('raf7d', p[4], p[0]);
  }

  // Lluvia: cada lectura es lo que cayó en la hora anterior. Las ventanas terminan en la última lectura.
  const mm = xs.filter((p) => p[5] !== null);
  const fin = mm.at(-1)?.[0] ?? 0;
  if (now - fin < 3 * HORA) {
    const sumar = (k: ClaveResumen, desde: number, horas: number) => {
      const v = mm.filter((p) => p[0] > desde);
      if (new Set(v.map((p) => Math.ceil(p[0] / HORA))).size < COBERTURA * horas) return;
      r[k] = [Math.round(v.reduce((a, p) => a + p[5]!, 0) * 10) / 10, fin];
    };
    for (const [k, h] of VENTANAS) sumar(k, fin - h * HORA, h);
    if (fin > medianoche) sumar('mmHoy', medianoche, Math.floor((fin - medianoche) / HORA));
  }
  return r;
}
