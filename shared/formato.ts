/** Números y horas en es-AR. Armar un formateador es caro y se usan miles de veces por minuto: cada uno se arma una vez. */
const nums = new Map<string, Intl.NumberFormat>();
export function numero(x: number, max = 3, min = 0): string {
  const k = `${min},${max}`;
  let f = nums.get(k);
  if (!f) nums.set(k, (f = new Intl.NumberFormat('es-AR', { maximumFractionDigits: max, minimumFractionDigits: min })));
  return f.format(x);
}

const HHMM = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
export const horaMinuto = (t: number): string => HHMM.format(t);
