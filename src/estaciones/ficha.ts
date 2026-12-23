/** Ficha de una estación (HTML de la tarjeta). */
import { VIEJA_MS, rumbo, type EstacionMeteo } from '../../shared/estaciones.ts';
import { esc } from '../ui/panel.ts';
import { lectura, rocioDe, sensacion } from './calculos.ts';

const n1 = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',').replace('-', '−');
export function hace(t: string, now: number): string {
  const m = Math.max(0, Math.round((now - Date.parse(t)) / 60_000));
  if (m < 1) return 'recién';
  return m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
const hora = (t: string) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });

const RED: Record<EstacionMeteo['red'], string> = {
  SMN: 'Servicio Meteorológico Nacional',
  METAR: 'Aeropuerto (METAR, por la NOAA)',
  DMH: 'DMH de Paraguay',
  INUMET: 'INUMET, Uruguay',
  INA: 'INA, Red Hidrológica Nacional',
};
const LLUVIA = { hora: 'en la última hora', dia: 'en el día', dato: 'en el último dato' } as const;

export function fichaEstacion(e: EstacionMeteo, now: number): string {
  const f: [string, string][] = [];
  const se = sensacion(e), ro = rocioDe(e), d24 = e.r?.dt24?.[0], calc = ' <span class="muted">(calculada)</span>';
  if (se !== null && e.temp !== null && Math.abs(se - e.temp) >= 1) f.push(['Sensación', `${n1(se)} °C${e.st === null ? calc : ''}`]);
  if (e.hum !== null) f.push(['Humedad', `${Math.round(e.hum)} %${e.humCalc ? ' <span class="muted">(calculada)</span>' : ''}`]);
  if (ro !== null) f.push(['Punto de rocío', `${n1(ro)} °C${e.rocio === null ? calc.replace('da)', 'do)') : ''}`]);
  if (e.viento !== null) f.push(['Viento', e.viento === 0 ? 'calma' : `${e.viento} km/h ${e.dir === null ? (e.red === 'INA' ? '' : '(dirección variable)') : `del ${rumbo(e.dir)}`}`]);
  if (e.rafaga !== null && e.rafaga > (e.viento ?? 0)) f.push(['Ráfaga', `${e.rafaga} km/h`]);
  if (e.lluviaAhora) f.push(['Llueve', `${n1(e.lluviaAhora)} mm/h`]);
  if (e.lluvia) f.push(['Lluvia', `${n1(e.lluvia.mm)} mm ${LLUVIA[e.lluvia.que]}`]);
  // Con lecturas salteadas la suma quedaría corta: ahí no va.
  const mm24 = e.r ? e.r.mm24?.[0] : e.lluvia24;
  if (mm24 !== null && mm24 !== undefined) f.push(['Últimas 24 h', `${n1(mm24)} mm`]);
  if (e.presion !== null) f.push(['Presión', `${n1(e.presion)} hPa${e.presionEn ? ` <span class="muted">${e.presionEn === 'mar' ? '(nivel del mar)' : '(en la estación)'}</span>` : ''}`]);
  if (d24 !== undefined) f.push(['Contra ayer', `${d24 > 0 ? '+' : ''}${n1(d24)} °C`]);
  const lee = lectura(e);
  const vieja = now - Date.parse(e.t) > VIEJA_MS;
  const fuente = `Fuente: ${RED[e.red]}${e.de && e.red !== 'INA' ? ` · estación de ${esc(e.de)}` : ''}.`;
  return `<p class="est-n">${esc(e.nombre)}</p>
  <div class="est-t">${e.temp !== null ? `<b>${n1(e.temp)} °C</b>` : ''}${e.cielo ? `<span>${esc(e.cielo)}</span>` : ''}</div>
  ${lee.length ? `<ul class="est-lee">${lee.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
  <dl>${f.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
  <p class="est-f"><span class="${vieja ? 'est-v' : ''}">Medido a las ${hora(e.t)} (${hace(e.t, now)})</span><br>${fuente}</p>`;
}
