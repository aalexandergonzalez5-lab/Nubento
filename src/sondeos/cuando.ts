/** «hoy 9 h», «ayer 21 h», «domingo 20, 9 h»: en hora argentina. */
export const TZ = 'America/Argentina/Buenos_Aires';
const dia = (t: number) => new Date(t).toLocaleDateString('es-AR', { timeZone: TZ });
export const cuandoSondeo = (iso: string, now: number, corto = false) => {
  const t = Date.parse(iso), h = new Date(t).toLocaleTimeString('es-AR', { hour: 'numeric', hour12: false, timeZone: TZ }).replace(/^0/, '') || '0';
  const d = dia(t) === dia(now) ? 'hoy' : dia(t) === dia(now - 86_400_000) ? 'ayer' : new Date(t).toLocaleDateString('es-AR', { weekday: corto ? 'short' : 'long', day: 'numeric', timeZone: TZ });
  return `${d}${/\d/.test(d) ? ',' : ''} ${h.split(':')[0]} h`;
};
