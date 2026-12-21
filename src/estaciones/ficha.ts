/** Ficha de una estación (HTML de la tarjeta). */
import { VIEJA_MS, rumbo, type EstacionMeteo } from '../../shared/estaciones.ts';
import { esc } from '../ui/panel.ts';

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
  WU: 'Weather Underground',
};
const LLUVIA = { hora: 'en la última hora', dia: 'en el día', dato: 'en el último dato' } as const;

export function fichaEstacion(e: EstacionMeteo, now: number): string {
  const f: [string, string][] = [];
  if (e.st !== null && e.temp !== null && Math.abs(e.st - e.temp) >= 1) f.push(['Sensación', `${n1(e.st)} °C`]);
  if (e.hum !== null) f.push(['Humedad', `${Math.round(e.hum)} %${e.humCalc ? ' <span class="muted">(calculada)</span>' : ''}`]);
  if (e.rocio !== null) f.push(['Punto de rocío', `${n1(e.rocio)} °C`]);
  if (e.viento !== null) f.push(['Viento', e.viento === 0 ? 'calma' : `${e.viento} km/h ${e.dir === null ? '(dirección variable)' : `del ${rumbo(e.dir)}`}`]);
  if (e.rafaga !== null && e.rafaga > (e.viento ?? 0)) f.push(['Ráfaga', `${e.rafaga} km/h`]);
  if (e.lluviaAhora) f.push(['Llueve', `${n1(e.lluviaAhora)} mm/h`]);
  if (e.lluvia) f.push(['Lluvia', `${n1(e.lluvia.mm)} mm ${LLUVIA[e.lluvia.que]}`]);
  if (e.presion !== null) f.push(['Presión', `${n1(e.presion)} hPa${e.presionEn ? ` <span class="muted">${e.presionEn === 'mar' ? '(nivel del mar)' : '(en la estación)'}</span>` : ''}`]);
  const vieja = now - Date.parse(e.t) > VIEJA_MS;
  const particular = e.red === 'WU';
  const fuente = particular
    ? `Estación particular de <a href="https://www.wunderground.com/dashboard/pws/${encodeURIComponent(e.id.slice(3))}" target="_blank" rel="noopener">Weather Underground</a>. No es oficial: puede estar mal ubicada o medir mal.`
    : `Fuente: ${RED[e.red]}${e.de ? ` · estación de ${esc(e.de)}` : ''}.`;
  return `<p class="est-n">${esc(e.nombre)}</p>
  <div class="est-t">${e.temp !== null ? `<b>${n1(e.temp)} °C</b>` : ''}${e.cielo ? `<span>${esc(e.cielo)}</span>` : ''}</div>
  <dl>${f.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
  <p class="est-f"><span class="${vieja ? 'est-v' : ''}">Medido a las ${hora(e.t)} (${hace(e.t, now)})</span><br>${fuente}</p>`;
}
