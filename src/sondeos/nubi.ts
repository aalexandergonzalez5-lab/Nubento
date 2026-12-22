/** «¿Qué dice el sondeo?»: el globo más cercano de las últimas 26 horas, en palabras. */
import type { Respuesta } from '../../shared/nubi.ts';
import type { PerfilResponse, SondeosResponse } from '../../shared/sondeos.ts';
import { cuentas } from '../../shared/sondeo-calc.ts';
import { n0 } from '../inicio/texto.ts';
import { kmEntre } from '../rios/logic.ts';
import { cuandoSondeo } from './cuando.ts';
import { lectura } from './texto.ts';

export const KM_SONDEO = 400;
export function sondeoCerca(d: SondeosResponse | null, p: { lat: number; lon: number }, now: number, perfil: (id: string, t: string) => PerfilResponse | null): Respuesta {
  if (!d) return { titulo: 'Todavía no tengo los sondeos', texto: 'Tardan un poco en cargar. Probá de nuevo en un minuto.', fuente: '' };
  const x = d.estaciones
    .filter((e) => e.sondeos.length && now - Date.parse(e.sondeos[0].t) < 26 * 3600_000)
    .map((e) => ({ e, km: kmEntre(p, e) }))
    .sort((a, b) => a.km - b.km)[0];
  const q = x && x.km <= KM_SONDEO ? perfil(x.e.id, x.e.sondeos[0].t) : null;
  if (!q) return { titulo: 'No hay un sondeo de hoy cerca', texto: `Ningún observatorio a menos de ${KM_SONDEO} km publicó un globo en las últimas horas.${x ? ` El más cercano es ${x.e.nombre}, a ${n0(x.km)} km.` : ''}`, fuente: 'Sondeos medidos por cada servicio meteorológico, republicados por la NOAA.', ir: 'sondeos', en: p };
  const c = cuentas(q.sondeo.niveles), L = lectura(c);
  return {
    titulo: L.titulo,
    texto: `Lo midió el globo de ${x.e.nombre} (${cuandoSondeo(q.sondeo.t, now)}, a ${n0(x.km)} km). ${L.texto}`,
    puntos: [c.mez && `CAPE de la capa mezclada: ${n0(c.mez.cape)} J/kg.`, c.cort6 !== null && `Cortante 0–6 km: ${n0(c.cort6 / 0.514444)} nudos.`, c.agua !== null && `Agua en la columna: ${n0(c.agua)} mm.`].filter((s): s is string => !!s),
    fuente: 'Medido, no pronóstico: es el aire a la hora del globo y cambia durante el día. Índices calculados por Nubento.',
    ir: 'sondeos',
    en: { lat: x.e.lat, lon: x.e.lon },
  };
}
